// Runs after `vite build`. Fails the build if the static site can't serve every
// public route, or if direct refreshes of unknown paths would 404 because the
// adapter-static fallback page is missing or uses page-relative asset paths.
import { existsSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Builder } from "@sveltejs/kit";
import config from "../svelte.config.js";

const frontEnd = resolve(import.meta.dirname, "..");
const serverOutput = join(frontEnd, ".svelte-kit", "output", "server");

// Ask the configured adapter where it writes pages and the fallback by running
// it against a builder that records calls instead of touching the filesystem.
async function adapterOutput() {
  let pages: string | undefined;
  let fallback: string | undefined;
  const noop = () => {};
  const builder = {
    config: { kit: { ...config.kit, files: { routes: "src/routes" } } },
    routes: [],
    log: Object.assign(noop, {
      error: noop,
      warn: noop,
      info: noop,
      minor: noop,
    }),
    rimraf: noop,
    generateEnvModule: noop,
    writeClient: noop,
    compress: async () => {},
    writePrerendered: (dir: string) => {
      pages = dir;
      return [];
    },
    generateFallback: async (file: string) => {
      fallback = file;
    },
  };
  await config.kit?.adapter?.adapt(builder as unknown as Builder);
  if (!pages) throw new Error("the adapter never wrote prerendered pages");
  return { pages: resolve(frontEnd, pages), fallback };
}

interface ManifestRoute {
  id: string;
  params: unknown[];
  page: { layouts: (number | undefined)[]; leaf: number } | null;
}
interface ServerNode {
  universal?: {
    trailingSlash?: string;
    entries?: () => Record<string, string>[];
  };
}

// Lists each prerendered URL with the file SvelteKit should have emitted for
// it under the route's trailingSlash page option (leaf overrides layouts).
async function expectedPages() {
  const { manifest } = await import(
    pathToFileURL(join(serverOutput, "manifest-full.js")).href
  );
  const nodes: ServerNode[] = await Promise.all(
    manifest._.nodes.map((load: () => Promise<ServerNode>) => load()),
  );
  const expected: { url: string; file: string }[] = [];
  for (const route of manifest._.routes as ManifestRoute[]) {
    if (!route.page) continue;
    const chain = [...route.page.layouts, route.page.leaf]
      .filter((index) => index !== undefined)
      .map((index) => nodes[index]);
    const slash =
      chain.findLast((node) => node.universal?.trailingSlash)?.universal
        ?.trailingSlash ?? "never";
    const leaf = nodes[route.page.leaf];
    const params =
      route.params.length === 0 ? [{}] : (leaf.universal?.entries?.() ?? []);
    if (params.length === 0) throw new Error(`${route.id} has no entries()`);
    for (const values of params) {
      const url = route.id.replace(/\[(\w+)\]/g, (_, name) => values[name]);
      const file =
        url === "/"
          ? "index.html"
          : slash === "always"
            ? `${url.slice(1)}/index.html`
            : `${url.slice(1)}.html`;
      expected.push({ url, file });
    }
  }
  return expected;
}

const isAppShell = (html: string) => html.includes("__sveltekit_");
const { pages, fallback } = await adapterOutput();
const expected = await expectedPages();
const failures: string[] = [];

for (const { url, file } of expected) {
  const path = join(pages, file);
  if (!existsSync(path)) failures.push(`${url}: missing ${file}`);
  else if (!isAppShell(readFileSync(path, "utf8")))
    failures.push(`${url}: ${file} is not a SvelteKit app shell`);
}

// Prerendered pages load `./_app/...`, which breaks one directory below the
// root. The adapter's fallback must load assets from the site root instead.
const appDir = config.kit?.appDir ?? "_app";
const base = config.kit?.paths?.base ?? "";
if (!fallback) {
  failures.push("adapter-static has no `fallback`; unknown paths will 404");
} else if (!existsSync(fallback)) {
  failures.push(`missing fallback page ${relative(pages, fallback)}`);
} else {
  const html = readFileSync(fallback, "utf8");
  const refPattern = new RegExp(`["'(]([^"'()\\s]*?/?${appDir}/)`, "g");
  const assetRefs = [...html.matchAll(refPattern)].map((match) => match[1]);
  const relativeRefs = assetRefs.filter((ref) => ref !== `${base}/${appDir}/`);
  if (!isAppShell(html) || assetRefs.length === 0)
    failures.push(`fallback ${relative(pages, fallback)} is not an app shell`);
  else if (relativeRefs.length > 0)
    failures.push(
      `fallback ${relative(pages, fallback)} loads assets from ${relativeRefs[0]}; ` +
        "it was overwritten by a prerendered page or is not the adapter fallback",
    );
}

if (failures.length > 0) {
  console.error(`Build verification failed:\n- ${failures.join("\n- ")}`);
  process.exit(1);
}

console.log(
  `Build verification passed: ${expected.length} pages and the ${relative(pages, fallback!)} fallback.`,
);

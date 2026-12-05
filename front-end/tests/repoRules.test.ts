// @vitest-environment node
// Repo conventions enforced as lints. Each failure message says what to do instead.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "svelte/compiler";
import { describe, expect, it } from "vitest";

const frontEnd = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(frontEnd, "src");

function listFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(frontEnd, join(entry.parentPath, entry.name)));
}

// `src/convex/` is legacy reference code; the app itself must not depend on it.
const appFiles = listFiles(src).filter(
  (file) => !file.startsWith("src/convex/"),
);
const svelteFiles = appFiles.filter((file) => file.endsWith(".svelte"));
const codeFiles = appFiles.filter((file) => /\.(svelte|ts|js)$/.test(file));

const bannedSvelteNodes: Record<string, string> = {
  UseDirective: "use:action — use an attachment ({@attach ...}) instead",
  ClassDirective:
    "class: directive — use class={[...]} or class={{...}} instead",
  OnDirective: "on: directive — use an event attribute such as onclick",
  SlotElement: "<slot> — use snippets and {@render ...}",
  SvelteComponent:
    "<svelte:component> — render the component variable directly",
};

function svelteViolations(file: string): string[] {
  const source = readFileSync(join(frontEnd, file), "utf8");
  const ast = parse(source, { modern: true });
  const at = (offset = 0) =>
    `${file}:${source.slice(0, offset).split("\n").length}`;
  const found: string[] = [];
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== "object") return;
    const { type, key, start } = node as {
      type?: string;
      key?: unknown;
      start?: number;
    };
    if (type && type in bannedSvelteNodes)
      found.push(`${at(start)}: ${bannedSvelteNodes[type]}`);
    if (type === "EachBlock" && !key)
      found.push(`${at(start)}: {#each} needs a stable key, e.g. (item.id)`);
    for (const [name, child] of Object.entries(node))
      if (name !== "parent") walk(child);
  };
  walk(ast.fragment);
  return found;
}

describe("Svelte component conventions", () => {
  it("finds the components to lint", () => {
    expect(svelteFiles.length).toBeGreaterThan(10);
  });

  it("uses Svelte 5 APIs and keyed each blocks", () => {
    expect(svelteFiles.flatMap(svelteViolations)).toEqual([]);
  });
});

describe("static frontend data source", () => {
  // The app reads bundled data from src/lib/data; it has no backend, Convex, or env config.
  const banned: [RegExp, string][] = [
    [/\bfetch\(/, "fetch() — read bundled data through $lib/data/staticData"],
    [/\$env\//, "$env import — the static demo takes no environment variables"],
    [
      /PUBLIC_CONVEX_URL|PUBLIC_API_URL|REACT_APP_API_URL/,
      "legacy backend URL variable",
    ],
    [
      /from\s+["'](convex(\/[^"']*)?|[^"']*\/convex(\/[^"']*)?)["']/,
      "Convex import — Convex code is legacy reference only",
    ],
  ];

  it("does not reach for a backend", () => {
    const violations = codeFiles.flatMap((file) => {
      const text = readFileSync(join(frontEnd, file), "utf8");
      return banned
        .filter(([pattern]) => pattern.test(text))
        .map(([, why]) => `${file}: ${why}`);
    });
    expect(violations).toEqual([]);
  });

  it("keeps the old REST wrapper deleted", () => {
    expect(appFiles).not.toContain("src/lib/api.ts");
  });
});

describe("asset placement", () => {
  it("keeps imported images in src/lib/assets (root-served files go in static/)", () => {
    const misplaced = appFiles.filter(
      (file) =>
        /\.(png|jpe?g|gif|svg|webp|avif|ico)$/i.test(file) &&
        !file.startsWith("src/lib/assets/"),
    );
    expect(misplaced).toEqual([]);
  });
});

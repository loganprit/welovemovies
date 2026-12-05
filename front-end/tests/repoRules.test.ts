// @vitest-environment node
// Repo conventions enforced as lints. Each failure message says what to do instead.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "svelte/compiler";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const frontEnd = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(frontEnd, "src");

function listFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      relative(frontEnd, join(entry.parentPath, entry.name))
        .split(sep)
        .join("/"),
    );
}

// `src/convex/` is legacy reference code; the app itself must not depend on it.
const appFiles = listFiles(src).filter(
  (file) => !file.startsWith("src/convex/"),
);
const svelteFiles = appFiles.filter((file) => file.endsWith(".svelte"));
const codeFiles = appFiles.filter((file) => /\.(svelte|ts|js)$/.test(file));

const lineOf = (source: string, offset: number) =>
  source.slice(0, offset).split("\n").length;

// --- Svelte 5 component conventions -------------------------------------

const bannedSvelteNodes: Record<string, string> = {
  UseDirective: "use:action — use an attachment ({@attach ...}) instead",
  ClassDirective:
    "class: directive — use class={[...]} or class={{...}} instead",
  OnDirective: "on: directive — use an event attribute such as onclick",
  SlotElement: "<slot> — use snippets and {@render ...}",
  SvelteComponent:
    "<svelte:component> — render the component variable directly",
};

function svelteViolations(source: string): string[] {
  const ast = parse(source, { modern: true });
  const found: string[] = [];
  if (ast.options?.runes === false)
    found.push(
      `${lineOf(source, ast.options.start)}: runes={false} — components must use runes mode`,
    );
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(walk);
    if (!node || typeof node !== "object") return;
    const {
      type,
      key,
      start = 0,
    } = node as {
      type?: string;
      key?: unknown;
      start?: number;
    };
    if (type && type in bannedSvelteNodes)
      found.push(`${lineOf(source, start)}: ${bannedSvelteNodes[type]}`);
    if (type === "EachBlock" && !key)
      found.push(
        `${lineOf(source, start)}: {#each} needs a stable key, e.g. (item.id)`,
      );
    for (const [name, child] of Object.entries(node))
      if (name !== "parent") walk(child);
  };
  walk(ast.fragment);
  return found;
}

// --- Static data source: no backend, Convex, or env config ---------------

const fetchWhy = "fetch — read bundled data through $lib/data/staticData";
const envWhy = "environment variable — the static demo takes no configuration";
const globalObjects = new Set(["globalThis", "window", "self", "global"]);
const viteBuiltinEnv = new Set(["MODE", "BASE_URL", "PROD", "DEV", "SSR"]);

function bannedSpecifier(specifier: string): string | undefined {
  if (/^\$env(\/|$)/.test(specifier)) return `$env import — ${envWhy}`;
  if (specifier.split("/").includes("convex"))
    return "Convex import — Convex code is legacy reference only";
}

// Name of a `.name` or `["name"]` member access, if `node` is one.
function memberName(node: ts.Node): string | undefined {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (
    ts.isElementAccessExpression(node) &&
    ts.isStringLiteralLike(node.argumentExpression)
  )
    return node.argumentExpression.text;
}

// True when `id` reads a binding rather than naming a property or declaration.
function isReference(id: ts.Identifier): boolean {
  const parent = id.parent;
  if (ts.isShorthandPropertyAssignment(parent)) return true;
  if (ts.isPropertyAccessExpression(parent)) return parent.expression === id;
  if (ts.isQualifiedName(parent)) return parent.left === id;
  // Declarations, members, labels and import/export specifiers name things.
  const { name, propertyName, label } = parent as {
    name?: ts.Node;
    propertyName?: ts.Node;
    label?: ts.Node;
  };
  return ![name, propertyName, label].includes(id);
}

/** Returns `[offset, why]` for each backend dependency in a TS/JS source. */
function backendViolations(code: string): [number, string][] {
  const file = ts.createSourceFile(
    "lint.ts",
    code,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  const found: [number, string][] = [];
  const flag = (node: ts.Node, why: string) =>
    found.push([node.getStart(file), why]);

  const visit = (node: ts.Node): void => {
    let specifier: ts.Node | undefined;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
      specifier = node.moduleSpecifier;
    else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference)
    )
      specifier = node.moduleReference.expression;
    else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument))
      specifier = node.argument.literal;
    else if (
      ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) &&
          node.expression.text === "require"))
    ) {
      specifier = node.arguments[0];
      if (!specifier || !ts.isStringLiteralLike(specifier))
        flag(node, "computed import specifier — import a literal path");
    }
    if (specifier && ts.isStringLiteralLike(specifier)) {
      const why = bannedSpecifier(specifier.text);
      if (why) flag(specifier, why);
    }

    // Bare `fetch`, `globalThis.fetch` and friends (aliases are caught where
    // they read it), and any destructured `fetch`, such as a load's `{ fetch }`.
    if (ts.isIdentifier(node) && node.text === "fetch" && isReference(node))
      flag(node, fetchWhy);
    if (
      memberName(node) === "fetch" &&
      ts.isIdentifier((node as ts.PropertyAccessExpression).expression) &&
      globalObjects.has(
        ((node as ts.PropertyAccessExpression).expression as ts.Identifier)
          .text,
      )
    )
      flag(node, fetchWhy);
    if (
      ts.isBindingElement(node) &&
      (node.propertyName ?? node.name).getText(file).replace(/["']/g, "") ===
        "fetch"
    )
      flag(node, fetchWhy);

    // `import.meta.env.X` beyond Vite's built-ins, and `process.env`.
    if (
      memberName(node) === "env" &&
      ts.isPropertyAccessExpression(node) &&
      ts.isMetaProperty(node.expression) &&
      node.expression.keywordToken === ts.SyntaxKind.ImportKeyword
    ) {
      const parent = node.parent;
      const isRead =
        (ts.isPropertyAccessExpression(parent) ||
          ts.isElementAccessExpression(parent)) &&
        parent.expression === node;
      const name = isRead ? memberName(parent) : undefined;
      if (!name || !viteBuiltinEnv.has(name))
        flag(node, `import.meta.env.${name ?? "*"} — ${envWhy}`);
    }
    if (
      memberName(node) === "env" &&
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "process"
    )
      flag(node, `process.env — ${envWhy}`);

    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

/** Lints a module's code; for a component, its scripts and template expressions. */
function sourceViolations(file: string, source: string): string[] {
  const chunks: [number, string][] = [];
  if (file.endsWith(".svelte")) {
    const ast = parse(source, { modern: true });
    for (const script of [ast.module, ast.instance])
      if (script) {
        // Svelte's parser adds offsets that the ESTree `Program` type omits.
        const { start, end } = script.content as unknown as {
          start: number;
          end: number;
        };
        chunks.push([start, source.slice(start, end)]);
      }
    // Template expressions are ESTree nodes, the only ones that carry `loc`.
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) return node.forEach(walk);
      if (!node || typeof node !== "object") return;
      const { start, end } = node as { start: number; end: number };
      if ("loc" in node)
        return void chunks.push([start, source.slice(start, end)]);
      for (const [name, child] of Object.entries(node))
        if (name !== "parent") walk(child);
    };
    walk(ast.fragment);
  } else {
    chunks.push([0, source]);
  }
  return chunks.flatMap(([base, code]) =>
    backendViolations(code).map(
      ([offset, why]) => `${lineOf(source, base + offset)}: ${why}`,
    ),
  );
}

const read = (file: string) => readFileSync(join(frontEnd, file), "utf8");

describe("Svelte component conventions", () => {
  it("finds the components to lint", () => {
    expect(svelteFiles.length).toBeGreaterThan(10);
  });

  it.each(svelteFiles)(
    "%s uses Svelte 5 APIs and keyed each blocks",
    (file) => {
      expect(svelteViolations(read(file))).toEqual([]);
    },
  );

  it("flags a component that opts out of runes mode", () => {
    expect(
      svelteViolations("<svelte:options runes={false} />\n<p>hi</p>"),
    ).toHaveLength(1);
  });
});

describe("static frontend data source", () => {
  it.each(codeFiles)("%s does not reach for a backend", (file) => {
    expect(sourceViolations(file, read(file))).toEqual([]);
  });

  it("keeps the old REST wrapper deleted", () => {
    expect(appFiles).not.toContain("src/lib/api.ts");
  });

  const bypasses: [string, string][] = [
    ["a.ts", 'await import("convex/browser");'],
    ["a.ts", 'await import("../convex/movies");'],
    ["a.ts", 'import "convex/server";'],
    ["a.ts", 'import { api } from /* c */ "../convex/movies";'],
    ["a.ts", 'export * from "$lib/convex/api";'],
    ["a.ts", 'const c = require("convex");'],
    ["a.ts", 'import { env } from "$env/dynamic/public";'],
    ["a.ts", "globalThis.fetch?.('/api');"],
    ["a.ts", "fetch ('/api');"],
    ["a.ts", "const get = globalThis.fetch; get('/api');"],
    ["a.ts", 'const get = window["fetch"]; get("/api");'],
    ["a.ts", "const { fetch: get } = globalThis;"],
    ["a.ts", "export const load = async ({ fetch }) => fetch('/api');"],
    ["a.ts", "const url = import.meta.env.VITE_API_URL;"],
    ["a.ts", "const { VITE_API_URL } = import.meta.env;"],
    ["a.ts", "const url = process.env.PUBLIC_API_URL;"],
    ["a.svelte", "<script>\n  fetch('/api');\n</script>"],
    ["a.svelte", '<script module>\n  import "convex/browser";\n</script>'],
    ["a.svelte", "<button onclick={() => fetch('/api')}>x</button>"],
  ];
  it.each(bypasses)("flags %s: %s", (file, code) => {
    expect(sourceViolations(file, code)).not.toEqual([]);
  });

  const allowed: [string, string][] = [
    ["a.ts", '// calls fetch() via $env/ and from "convex" in prose\n'],
    ["a.ts", "class Cache { fetch(id: number) { return id; } }"],
    ["a.ts", "const cache = new Map(); cache.fetch?.(1);"],
    ["a.ts", "const o = { fetch: 1 }; o.fetch;"],
    ["a.ts", "if (import.meta.env.DEV) console.log(import.meta.env.MODE);"],
    ["a.ts", 'import "$lib/data/staticData"; import "convex-test";'],
    ["a.svelte", "<!-- fetch() from convex -->\n<p>{cache.fetch(1)}</p>"],
  ];
  it.each(allowed)("allows %s: %s", (file, code) => {
    expect(sourceViolations(file, code)).toEqual([]);
  });
});

describe("asset placement", () => {
  it("keeps imported images in src/lib/assets (root-served files go in static/)", () => {
    const misplaced = appFiles.filter(
      (file) =>
        /\.(a?png|jpe?g|gif|svg|webp|avif|ico)$/i.test(file) &&
        !file.startsWith("src/lib/assets/"),
    );
    expect(misplaced).toEqual([]);
  });
});

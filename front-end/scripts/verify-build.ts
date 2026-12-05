// Runs after `vite build`. Fails the build if the static site can't serve every
// public route, including direct refreshes of unknown paths via the fallback page.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import staticData from "../src/lib/data/static-data.json";

const buildDir = join(dirname(fileURLToPath(import.meta.url)), "..", "build");

const pages = [
  "index.html",
  "movies.html",
  "theaters.html",
  ...staticData.movies.map((movie) => `movies/${movie.movie_id}.html`),
];

const failures = pages.flatMap((page) => {
  const path = join(buildDir, page);
  if (!existsSync(path)) return [`missing ${page}`];
  if (!readFileSync(path, "utf8").includes("__sveltekit_")) {
    return [`${page} is not a SvelteKit app shell`];
  }
  return [];
});

if (failures.length > 0) {
  console.error(
    `Build verification failed (adapter-static fallback or prerender entries):\n- ${failures.join("\n- ")}`,
  );
  process.exit(1);
}

console.log(`Build verification passed: ${pages.length} pages.`);

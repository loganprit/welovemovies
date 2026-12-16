# Agent Guide

WeLoveMovies is a Bun-managed SvelteKit static site (Svelte 5, adapter-static)
that serves bundled demo data from `front-end/src/lib/data/`.

- `front-end/src/convex/` and `back-end/` are legacy code kept for rollback and
  as the seed source for `bun run seed:export`. Leave them alone unless the task
  targets them.
- Before finishing, run `bun run check`. It type-checks with warnings as errors,
  runs the tests (including the repo-rule lints in `front-end/tests/`), builds,
  and verifies every route was emitted.
- `bun run check` can't see rendering. After UI changes, open the affected
  routes from `bun run start`; after route or layout changes, open all of them.

## Keep going

Before you stop, ask yourself: "Is there a next step the user would want me to take?" If so, keep going until the requested work is complete. Stay within the user's authorized scope and pause when required approval or missing information blocks the next step.

## Code Review Rules

- A failed or aborted fetch must not stay in a cache. Evict the entry on failure, and never cache a fallback value created by cancellation.
- In Svelte 5 components, a local value that changes and that an `$effect` must react to has to be `$state`. Props and `$derived` values are already tracked, and constants and imported functions need no tracking, so don't ask to convert them. Timers or listeners a component starts must be cleaned up when it is destroyed.

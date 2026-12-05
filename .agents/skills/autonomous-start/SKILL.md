---
name: autonomous-start
description: Choose and carry a small verified welovemovies task when the user delegates task selection; `--full` additionally authorizes merge and cleanup.
---

# Autonomous Start

Use this skill when Logan delegates task selection for WeLoveMovies. If Logan
names a specific task, follow it instead of choosing one.

If the request includes `--full`, treat that as explicit permission to continue
past merge-ready through merge and cleanup. Without `--full`, stop once the
change is merge-ready unless Logan explicitly asks to keep going.

## Choose The Slice

Check `git status --short --branch` and `git log --oneline -5`, then inspect the
relevant area of `front-end/`. Pick work in this order:

1. The explicit task Logan named.
2. A small fix needed by current local changes or a failing `bun run check`.
3. A stale documentation/content mismatch between `README.md`, `AGENTS.md`, the
   package manifests, and the bundled data helpers.
4. A tightly scoped UI, accessibility, performance, or maintenance improvement
   that `bun run check` and a browser look can verify.

Don't invent broad redesigns, large refactors, roadmap documents, or backlog
systems. If several slices fit, choose the smallest user-visible or
validation-relevant one and say why.

## Do The Work

1. For tracked changes, create an isolated git worktree on a `codex/` branch
   unless Logan tells you to work in the current checkout.
2. Preserve unrelated local changes. Never revert existing edits unless Logan
   explicitly asks.
3. If the slice is multi-step or spans multiple subsystems, use the normal plan
   workflow before implementation.

## Finish The Slice

1. Verify as `AGENTS.md` says, then summarize the branch state and whether the
   work is ready to commit, push, or open as a PR.
2. When waiting for Codex review, check both review/comment signals and PR
   description reactions before deciding whether to keep waiting.
3. Treat the PR as merge-ready only when required checks pass, it is not a draft,
   an independent review of the current commit is explicitly completed and
   approved, and actionable review feedback is resolved.
4. If `--full` was requested and the PR is merge-ready, merge it, sync the base
   checkout, remove the feature worktree, delete local and remote feature
   branches when appropriate, and run `git fetch --prune origin`.
5. Stop any leftover subagents and leave a concise handoff.

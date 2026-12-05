---
name: svelte-core-bestpractices
description: Apply Svelte 5 guidance when authoring or reviewing components that use runes, events, snippets, context, or component styling.
---

Runes mode, Svelte 5 event and snippet APIs, keyed `{#each}` blocks, and the
bans on `use:`, `class:`, `<slot>` and `<svelte:component>` are enforced by
`bun run check`. This skill covers the judgment calls those checks can't make.

## Reactivity

- Use `$state` only for values that drive a template, `$derived` for computed
  values, and `$effect` only for external synchronization. Do not update state
  from an effect when an expression or event handler is enough.
- Treat `$props` as changing; derive values that depend on them.
- Use `$inspect` while debugging reactive dependencies; see
  [the reference](references/$inspect.md).

## Components

- Use `<svelte:window>` or `<svelte:document>` for global listeners instead of
  `onMount` or an effect.
- Prefer snippets and `{@render ...}` for reusable markup; see
  [snippets](references/snippet.md) and [rendering](references/@render.md).
- Use a stable unique key in `{#each}`; see [each blocks](references/each.md).
- Use `createContext` for shared state scoped to a component tree.

## Styling and integrations

- Use CSS custom properties when a parent needs to style a child component.
- Use attachments for DOM or library integration; see
  [attachments](references/@attach.md).
- Use function bindings when validation or transformation belongs at the
  binding boundary; see [bindings](references/bind.md).
- Async expressions and `hydratable` require the experimental async setting;
  read [await expressions](references/await-expressions.md) and
  [hydratable](references/hydratable.md) before using them.

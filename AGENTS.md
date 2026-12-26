# Agent guide

Scout is a typed search client over many search engines: one index declaration,
one immutable search builder and one filter language, translated by an adapter
for each engine. Before changing code, read `CONTRIBUTING.md` for layout and
style, `docs/internals/architecture.md` for the invariants, and the tests beside
the file you touch.

- The model: `index()` declares what a search may do, `Scout` binds one adapter
  to each index, and the core resolves, normalises, dispatches, validates and
  pages. An adapter translates one request onto one engine and nothing more.
  The core never branches on an adapter name.
- `matchesFilter` is the truth. Every adapter has to find exactly the documents
  that it finds, or refuse the search with `unsupported-feature` before anything
  is sent. A filter that finds too much can show somebody a document that it
  should have hidden, so treat that as the worst kind of bug. Look at lists,
  missing fields and negations first: that is where engines differ.
- Uncertainty is kept. A total, a facet or a next page that the engine did not
  commit to is never presented as if it had.
- Provider SDKs are injected by the application and typed structurally. No
  package imports one at runtime, and `src/<name>.contracts.ts` pins the types.
- Adding an adapter: follow `docs/writing-an-adapter.md` and the skill in
  `packages/core/skills/write-adapter`. Run `testSearchAdapter`, and add its real
  engine to `scripts/backends/compose.yaml` when there is an image.
- Style: `type` over `interface`, no `enum`, no `switch`, no `any`, no `as` casts
  or `as const`, no non-null `!`, no `void` operator, no `&&` as control flow, no
  `??=`, `||=` or `&&=`, braces on every `if`, no `else` after a `return`,
  `assertUnreachable` at union dispatch, early returns, arrow functions exported
  one per file, `src/...` imports, re-exports only at package entry points, JSDoc
  with an example on public exports. Helpers are named for what they return.
  Comments say why. No em dashes in code, comments or prose.
- Style carve-outs, each with a comment saying why: `function` overloads where a
  runtime name erases a type that the caller has, as in `createFilterFields` and
  `createSearchBuilder`, and method syntax where Orama's own generic function has
  to be accepted.
- TypeScript 6 and 7 both have to accept the code, and no type may be `any`, also
  when nobody wrote it: `pnpm test:any` finds what TypeScript inferred.
- `ASSAY_CANON=<checkout> pnpm lint:canon` runs Canon, the ESLint preset of the
  owner. A rule that does not fit is switched off in `scripts/lint-canon.mjs`
  with its reason.
- A new test is watched failing before it is trusted. A new guard gets a mistake
  in `scripts/mutants.mjs`, which a test has to notice.
- After an upgrade, look for a second copy of React, Vue, Svelte or Vitest in
  `pnpm-lock.yaml`. The React of the Expo example is one on purpose.
- The laws in `packages/core/src/laws` and `packages/internal/oracle` say what is
  true for every story. A new engine gets a truth test beside its conformance
  test. A law is written from the docs, and never from the code.
- What never ran stays on `docs/verification.md` until it really ran.
- A change to behavior that a skill describes updates the skill in the same
  commit, and records it as `CONTRIBUTING.md` says.
- Verify with `pnpm check`, and with `pnpm attack` after a change in the core or
  in an adapter. Do not commit, push or publish unless asked, and never add an
  agent attribution trailer or footer anywhere.

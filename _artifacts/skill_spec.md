# Scout skill spec

Scout runs one typed search against several engines: the index declaration is the contract every search, filter, sort, facet and highlight is checked against, the builder is immutable and produces a deterministic query identity, and each adapter translates a request for one engine and refuses what it cannot express. The skills teach results kept in TanStack Query instead of copied into state, one Scout per security context with disposal on change, declarations as typed contracts, and adapters that report what the engine said instead of emulating it.

## Domains

| Domain             | Description                                                                                                   | Skills                                                                                                                                                                                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Declaring indexes  | The index declaration as the typed contract every search is checked against, and one adapter bound per index. | declare-indexes                                                                                                                                                                                                                                     |
| Searching          | Immutable searches, and reading totals, pages, facets, highlights and errors as the engine reported them.     | build-searches                                                                                                                                                                                                                                      |
| Scout lifecycle    | Where a Scout lives, when it is disposed, what an abort stops, and credentials kept out of query identity.    | scout-lifecycle                                                                                                                                                                                                                                     |
| Caching searches   | TanStack Query options, keys, infinite pages and framework subscriptions over Scout searches.                 | query-searches                                                                                                                                                                                                                                      |
| Connecting engines | Adapters for each engine, existing or new, and what each one refuses.                                         | write-adapter, typesense-adapter, http-adapter, orama-adapter, minisearch-adapter, fuse-adapter, algolia-adapter (planned), meilisearch-adapter (planned), mongodb-adapter (planned), elasticsearch-adapter (planned), opensearch-adapter (planned) |
| Testing searches   | Tests for search code over the mock adapter.                                                                  | test-searches                                                                                                                                                                                                                                       |
| Adopting Scout     | Moving an application from direct engine SDK calls to Scout.                                                  | migrate-to-scout (planned)                                                                                                                                                                                                                          |

## Skill Inventory

| Skill              | Type        | Domain    | Package                      | Failure modes |
| ------------------ | ----------- | --------- | ---------------------------- | ------------- |
| declare-indexes    | core        | indexes   | packages/core                | 5             |
| build-searches     | core        | searching | packages/core                | 6             |
| scout-lifecycle    | core        | lifecycle | packages/core                | 7             |
| write-adapter      | core        | engines   | packages/core                | 6             |
| test-searches      | core        | testing   | packages/core                | 6             |
| query-searches     | composition | caching   | packages/tanstack-query      | 8             |
| typesense-adapter  | sub-skill   | engines   | packages/adapters/typesense  | 5             |
| http-adapter       | sub-skill   | engines   | packages/adapters/http       | 6             |
| orama-adapter      | sub-skill   | engines   | packages/adapters/orama      | 6             |
| minisearch-adapter | sub-skill   | engines   | packages/adapters/minisearch | 5             |
| fuse-adapter       | sub-skill   | engines   | packages/adapters/fuse       | 5             |

## Failure Mode Inventory

### declare-indexes (5 failure modes)

| #   | Mistake                                            | Priority | Source                                                 |
| --- | -------------------------------------------------- | -------- | ------------------------------------------------------ |
| 1   | Declaring a field the engine is not configured for | HIGH     | docs/indexes.md#filterable-facetable-and-highlightable |
| 2   | An id that is not stable                           | HIGH     | docs/indexes.md#the-document-id                        |
| 3   | An asynchronous schema                             | HIGH     | src/utils/internal/validateDocument.ts                 |
| 4   | Index names from runtime strings                   | MEDIUM   | src/utils/Scout.ts                                     |
| 5   | Hiding `skipped`                                   | MEDIUM   | docs/indexes.md#invalid-documents                      |

### build-searches (6 failure modes)

| #   | Mistake                                          | Priority | Source                                                                            |
| --- | ------------------------------------------------ | -------- | --------------------------------------------------------------------------------- |
| 1   | Discarding the returned builder                  | HIGH     | docs/search-builder.md                                                            |
| 2   | Copying results into component state             | HIGH     | docs/tanstack-query.md                                                            |
| 3   | Treating `page.next === "unknown"` as the end    | HIGH     | docs/pagination.md                                                                |
| 4   | Filtering, sorting or counting the returned page | HIGH     | docs/facets.md#counts-are-scoped-to-the-result-including-the-filter-on-that-field |
| 5   | Turning highlight parts back into HTML           | HIGH     | docs/security.md#highlights-cannot-inject-markup                                  |
| 6   | Retrying every failure                           | MEDIUM   | docs/tanstack-query.md#defaults-stay-yours                                        |

### scout-lifecycle (7 failure modes)

| #   | Mistake                                            | Priority | Source                                                  |
| --- | -------------------------------------------------- | -------- | ------------------------------------------------------- |
| 1   | One instance and one cache across accounts         | CRITICAL | docs/security.md#one-scout-per-security-context         |
| 2   | A module singleton on the server                   | CRITICAL | docs/security.md#server-rendering                       |
| 3   | Treating filters as authorization                  | HIGH     | docs/security.md#use-the-engines-restricted-credentials |
| 4   | Creating or disposing a Scout in render code       | HIGH     | docs/troubleshooting.md#disposed                        |
| 5   | Swapping the session from an effect                | HIGH     | docs/security.md#one-scout-per-security-context         |
| 6   | Capturing an instance that a session swap disposes | HIGH     | src/utils/internal/executeSearch.ts                     |
| 7   | Expecting `dispose()` to close the client          | MEDIUM   | src/utils/Scout.ts                                      |

### write-adapter (6 failure modes)

| #   | Mistake                                          | Priority | Source                                                            |
| --- | ------------------------------------------------ | -------- | ----------------------------------------------------------------- |
| 1   | Emulating a feature over the returned page       | CRITICAL | docs/writing-an-adapter.md#decide-the-mapping-before-you-write-it |
| 2   | Fixed highlight tags or returned markup          | HIGH     | docs/highlights.md#a-document-cannot-forge-a-match                |
| 3   | Fabricating an exact total                       | HIGH     | src/types/SearchTotal.ts                                          |
| 4   | Unescaped values and token equality              | HIGH     | docs/writing-an-adapter.md#translating-a-filter                   |
| 5   | A credential, or no revision, in the fingerprint | HIGH     | docs/writing-an-adapter.md#fingerprint                            |
| 6   | Owning the client                                | MEDIUM   | docs/writing-an-adapter.md#the-sdk-is-injected-never-imported     |

### test-searches (6 failure modes)

| #   | Mistake                                              | Priority | Source                                  |
| --- | ---------------------------------------------------- | -------- | --------------------------------------- |
| 1   | Mocking Scout instead of binding the mock adapter    | HIGH     | src/mock/createMockSearchAdapter.ts     |
| 2   | Asserting that a search ran instead of what it asked | HIGH     | src/types/AdapterSearchRequest.ts       |
| 3   | Fixture documents that fail the schema               | HIGH     | src/utils/internal/mapSearchResponse.ts |
| 4   | Expecting the mock to evaluate filters               | MEDIUM   | src/mock/createMockSearchAdapter.ts     |
| 5   | Settling a request that is not held                  | MEDIUM   | src/mock/createMockSearchAdapter.ts     |
| 6   | Sharing one instance across tests                    | MEDIUM   | src/mock/createMockSearchAdapter.ts     |

### query-searches (8 failure modes)

| #   | Mistake                                          | Priority | Source                                                    |
| --- | ------------------------------------------------ | -------- | --------------------------------------------------------- |
| 1   | Copying results into state from an effect        | HIGH     | docs/tanstack-query.md#what-queryoptions-actually-returns |
| 2   | Writing the query key by hand                    | HIGH     | docs/internals/query-identity.md                          |
| 3   | Wrapping `queryFn` without forwarding the signal | HIGH     | src/queryOptions.ts                                       |
| 4   | Stitching pages together in state                | HIGH     | docs/recipes.md#de-duplicate-after-flattening             |
| 5   | Building options once in Vue, Solid or Svelte    | HIGH     | references/frameworks.md                                  |
| 6   | Casting a URL value into `.sort()`               | MEDIUM   | src/queryOptions.ts                                       |
| 7   | Memoizing the search to keep the key stable      | MEDIUM   | src/queryOptions.ts                                       |
| 8   | Flattening in render where identity matters      | MEDIUM   | src/flattenHits.ts                                        |

### typesense-adapter (5 failure modes)

| #   | Mistake                                                      | Priority | Source                                                  |
| --- | ------------------------------------------------------------ | -------- | ------------------------------------------------------- |
| 1   | A collection schema that does not serve the declaration      | HIGH     | README.md#what-it-translates                            |
| 2   | Trimming documents with `include_fields` or `exclude_fields` | HIGH     | src/utils/getSearchParameters.ts                        |
| 3   | The admin key in the browser, or the key in identity         | HIGH     | docs/security.md#use-the-engines-restricted-credentials |
| 4   | Assuming every facet value is listed                         | MEDIUM   | src/utils/getFacetsFromResponse.ts                      |
| 5   | Pages above 250 or sorts over more than three fields         | MEDIUM   | src/utils/constants/limits.ts                           |

### http-adapter (6 failure modes)

| #   | Mistake                                     | Priority | Source                                                  |
| --- | ------------------------------------------- | -------- | ------------------------------------------------------- |
| 1   | Trusting the search the browser sent        | CRITICAL | docs/security.md#use-the-engines-restricted-credentials |
| 2   | A credential in the fingerprint             | HIGH     | src/http.ts                                             |
| 3   | Dropping the signal                         | HIGH     | README.md#the-request                                   |
| 4   | Capturing the token when the Scout is built | HIGH     | src/types/HttpRequest.ts                                |
| 5   | Counting the total from the page            | MEDIUM   | src/http.ts                                             |
| 6   | Expecting the adapter to retry              | MEDIUM   | README.md#behavior                                      |

### orama-adapter (6 failure modes)

| #   | Mistake                                         | Priority | Source                           |
| --- | ----------------------------------------------- | -------- | -------------------------------- |
| 1   | Filtering a property declared `string` in Orama | HIGH     | src/utils/getWhereFromFilter.ts  |
| 2   | Searching a property declared `enum` in Orama   | HIGH     | src/utils/getSearchParameters.ts |
| 3   | A revision that never changes                   | HIGH     | src/orama.ts                     |
| 4   | Asking Orama for highlights                     | HIGH     | src/orama.ts                     |
| 5   | Expecting an abort to stop the work             | MEDIUM   | README.md#cancellation           |
| 6   | Browsing with a negation after removals         | MEDIUM   | README.md#oramas-own-quirks      |

### minisearch-adapter (5 failure modes)

| #   | Mistake                         | Priority | Source                             |
| --- | ------------------------------- | -------- | ---------------------------------- |
| 1   | Results missing schema fields   | HIGH     | src/utils/getDocumentFromResult.ts |
| 2   | Browsing without the wildcard   | HIGH     | src/utils/getResultsFromIndex.ts   |
| 3   | A revision that never changes   | HIGH     | src/minisearch.ts                  |
| 4   | Functions in provider options   | MEDIUM   | src/types/MiniSearchProfile.ts     |
| 5   | Asking for facets or highlights | MEDIUM   | src/minisearch.ts                  |

### fuse-adapter (5 failure modes)

| #   | Mistake                                              | Priority | Source                           |
| --- | ---------------------------------------------------- | -------- | -------------------------------- |
| 1   | A searchable or profile field that is not a Fuse key | HIGH     | src/utils/getQueryFromRequest.ts |
| 2   | Highlights without `includeMatches`                  | HIGH     | src/fuse.ts                      |
| 3   | A revision that never changes                        | HIGH     | src/fuse.ts                      |
| 4   | A narrower profile with extended or token search     | MEDIUM   | src/utils/getQueryFromRequest.ts |
| 5   | Expecting facets or provider options                 | MEDIUM   | src/fuse.ts                      |

## Tensions

| Tension                              | Skills                                                                                                 | Implication                                                                                                                                                           |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cancellation is not uniform          | scout-lifecycle ↔ typesense-adapter ↔ http-adapter ↔ orama-adapter ↔ minisearch-adapter ↔ fuse-adapter | Treating an abort as free on an in-process engine spends CPU on every superseded keystroke over a large corpus; debounce input there.                                 |
| Revision versus invalidation         | query-searches ↔ orama-adapter ↔ minisearch-adapter ↔ fuse-adapter ↔ write-adapter                     | Bumping the revision alone leaves the visible list stale, and invalidating alone lets other cached searches answer from the old corpus later; a write path does both. |
| Refusal versus in-process evaluation | write-adapter ↔ build-searches ↔ orama-adapter ↔ minisearch-adapter ↔ fuse-adapter                     | Copying the in-process approach into a remote adapter filters only the returned page, which produces totals, facets and pages that look right and are wrong.          |
| Which provider errors are transient  | build-searches ↔ query-searches ↔ typesense-adapter ↔ orama-adapter                                    | A retry policy over `provider` errors needs a cap, and a `provider` error that repeats on every search points at the engine's schema, not the network.                |

## Cross-References

| From            | To                | Reason                                                                                                            |
| --------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------- |
| declare-indexes | typesense-adapter | The declaration does not configure the engine; the Typesense collection schema has to serve every declared field. |
| declare-indexes | orama-adapter     | Orama's property kinds decide which declared fields can be searched, filtered, faceted and sorted.                |
| build-searches  | query-searches    | Results belong in TanStack Query's cache, not in component state.                                                 |
| scout-lifecycle | query-searches    | Disposing a Scout on a session change goes with clearing the QueryClient that cached its results.                 |
| test-searches   | write-adapter     | An adapter of your own is verified with the conformance suite; the mock adapter is for code that searches.        |
| http-adapter    | write-adapter     | A backend that answers the wire format owes the same honesty as an adapter, and the conformance suite checks it.  |

## Subsystems & Reference Candidates

| Skill          | Subsystems                                                                | Reference candidates                        |
| -------------- | ------------------------------------------------------------------------- | ------------------------------------------- |
| build-searches | filters, sorts and profiles, pages and totals, facets, highlights, errors | errors (references/errors.md)               |
| query-searches | single and infinite queries, React, Vue, Solid, Svelte                    | frameworks (references/frameworks.md)       |
| write-adapter  | filter translation, highlights, totals, fingerprint, conformance suite    | remote-engine (references/remote-engine.md) |
| test-searches  | mock adapter, held answers, refusals and failures                         | none                                        |

## Remaining Gaps

| Skill                 | Question                                                                                        | Status |
| --------------------- | ----------------------------------------------------------------------------------------------- | ------ |
| migrate-to-scout      | Write the migration skill from direct engine SDK calls to Scout.                                | open   |
| algolia-adapter       | Write the algolia adapter skill.                                                                | open   |
| meilisearch-adapter   | Write the meilisearch adapter skill.                                                            | open   |
| mongodb-adapter       | Write the mongodb adapter skill.                                                                | open   |
| elasticsearch-adapter | Write the elasticsearch adapter skill.                                                          | open   |
| opensearch-adapter    | Write the opensearch adapter skill.                                                             | open   |
| query-searches        | Type-check the Vue and Svelte components that call the composables in references/frameworks.md. | open   |
| typesense-adapter     | Run the collection schema and scoped key examples against a Typesense server.                   | open   |
| http-adapter          | Show and test a backend that answers the wire format.                                           | open   |

## Recommended Skill File Structure

- **Core skills:** declare-indexes, build-searches, scout-lifecycle, write-adapter, test-searches
- **Composition skills:** query-searches
- **Sub-skills:** typesense-adapter, http-adapter, orama-adapter, minisearch-adapter, fuse-adapter; algolia-adapter, meilisearch-adapter, mongodb-adapter, elasticsearch-adapter and opensearch-adapter (planned)
- **Lifecycle skills:** migrate-to-scout (planned)
- **Reference files:** build-searches (errors), query-searches (frameworks)

## Composition Opportunities

| Library                            | Integration points                                                                        | Composition skill needed?                                |
| ---------------------------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| TanStack Query                     | queryOptions, infiniteQueryOptions and flattenHits from @priemskiyyy/scout-tanstack-query | yes, query-searches                                      |
| React, Vue, Solid and Svelte Query | the same options in each framework's query function                                       | no, covered by query-searches (references/frameworks.md) |
| Zod, Valibot, ArkType              | Standard Schema index schemas                                                             | no, covered by declare-indexes                           |

## Coverage and batch history

### Batch 1: 2026-12-14, all packages 0.1.0, source revision 5714529

- **Scope:** 11 skills: the index declaration, searching, lifecycle, writing an adapter and testing in core; TanStack Query; and the Typesense, HTTP, Orama, MiniSearch and Fuse.js adapters. The mock adapter and the conformance suite are taught inside the core skills. Scout ships no devtools package. The Algolia, Meilisearch, MongoDB, Elasticsearch and OpenSearch adapters and migration from direct engine SDK calls are planned entries.
- **Sources:** every claim was read against the package sources and docs. Behavior the sources leave open was probed against the workspace builds: Orama failing a typed query over an `enum` property with `provider`, Orama's truncated string facet setting `exhaustive` to `false`, MiniSearch refusing an empty query without the wildcard and a function in provider options, Fuse.js refusing only the profiles that search a missing key and only non-blank queries on a narrower profile with extended or token search, Fuse.js returning an unmatched text field as one unmatched part, the revision changing query keys, and `queryOptions` throwing for an undeclared sort.
- **Decisions:**
  - Prerequisites in another package use the consumer form `@priemskiyyy/scout#<skill>`, because `requires` resolves bare names within the owning package only.
  - The adapter skills are typed `sub-skill`: each extends declare-indexes for one engine. query-searches is typed `composition`, because it joins Scout with TanStack Query.
  - Examples import the declaration from `src/products` and the instance from `src/search`, as the docs do, so the fences of a skill compile together. The Orama skill declares its own index, because the shared one searches `brand`, which Orama cannot search as an `enum`.
  - Solid examples carry `/** @jsxImportSource solid-js */` so they are checked against Solid's JSX types; the reference says a Solid project sets this in tsconfig instead.
  - Examples that read `import.meta.env` reference `vite/client`, as a Vite application already does.
  - React examples name the result type from the function that builds the search, and retry callbacks take `ScoutError | Error`. Both are correct under strict options and keep `intent maintainer validate` passing, which resolves workspace packages to `src/` and loses their types through internal imports.
  - No fence is marked `no-check`.
  - The package contents check (`scripts/verify-packages.mjs`) rejects only sources, tests, fixtures and contracts, so the `skills/` entries that sync adds to `files` pass without a change.
- **Checks:**
  - `intent maintainer validate`: 11 skill files pass.
  - Every ts and tsx fence (59, none `no-check`) also compiled under strict options (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`) against the workspace builds; 0 diagnostics.
  - 6 test files from two skills ran under vitest: 22 tests pass (test-searches 6, write-adapter 16 with the conformance suite).
  - Mutations were caught: a misspelled import, facet name, query option, document field and error property failed the type checks; removing `matchesFilter` from the example adapter failed 6 conformance tests.
  - An independent review of every claim against the sources reported 14 findings, all confirmed and corrected: Orama searching an `enum` property, the order of repeated `where` calls in the key, what a revision bump does to a query already on screen, stale results from a fixed revision expiring with `staleTime`, what `exhaustive` means per engine, Fuse.js unmatched highlight parts, refusals that arrive after the request (HTTP refusals, a Typesense preset that turns on grouping), valid `Date` values in provider options, failures Scout does not detect itself, facet decode errors carrying no `cause`, Fuse.js refusing only profiles that search a missing key, the blank query on a narrower Fuse.js profile, the code for an Orama sort on a missing property, and when an unresolved MiniSearch hit fails validation. None was rejected.
  - docs/adapters.md, docs/facets.md, docs/highlights.md, docs/index.md, docs/internals/architecture.md, docs/search-builder.md, docs/troubleshooting.md, docs/verification.md, docs/writing-an-adapter.md, packages/core/README.md and packages/adapters/fuse/README.md were corrected with them, together with the claim that `page(2)` is refused at runtime (it is a compile error) and that the HTTP adapter owns `fetch` and status checks (the application's `request` does).
- **Remaining work:** the planned adapter and migration skills; Vue and Svelte components that call the composables in the frameworks reference; the Typesense examples against a server; a backend answering the wire format.

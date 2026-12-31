# Changelog

## @priemskiyyy/scout-algolia 0.1.2 - 2026-12-31

- A filter by a very small or a very large number, such as `1e-7` or `1e21`, works. It was sent with an exponent, which Algolia's grammar does not know, so the whole search failed.
- A filter by a string that is empty or only blanks is refused with `unsupported-feature` before anything is sent. Algolia failed the search for an empty one, and found nothing for blanks, so `neq` would have found what it should hide.
- The adapter has run against hosted Algolia: the shared suite, and random filters compared with a plain list. The README now says how Algolia compares: strings without case, accents and outer spaces, and numbers to the third decimal.

## @priemskiyyy/scout 0.1.3 - 2026-12-31

- Provider options of another JavaScript realm are plain data. A test in Jest runs in a realm of its own, so what `await response.json()` and `structuredClone()` give there comes from another one. `key()` and `execute()` refused such options as "an instance of Object", and a Date in them as "an instance of Date". A finished app is hardly affected, because it has one realm. A Map and a class instance are refused as before.

## @priemskiyyy/scout-mongodb 0.1.2 - 2026-12-30

- It takes version 8 of the `mongodb` driver too. The shared suite ran with it against a real MongoDB Search. That driver needs Node.js 22.24 or newer. With version 7 nothing changes.

## @priemskiyyy/scout 0.1.2 - 2026-12-27

- **Security.** A filter operand of the wrong type is refused with `configuration`, as the documentation says. From JavaScript, or from a filter built by hand out of a URL, `notIn("")` dropped the filter, `in("Sony")` filtered by its letters, and a string for `gt`, `gte`, `lt`, `lte` or `between` was written into the engine's filter without quotes. `null`, a `Date`, a `bigint` and a `Set` are refused too. Correct TypeScript never passed one.
- A provider option set to `undefined` is left out, as it is in the identity. It switched off the same option of a profile on Meilisearch, Algolia and MiniSearch, while both searches shared one cache entry.
- An adapter that serves several indexes is disposed once.
- A shift or an escape character (U+000E, U+000F or U+001B) no longer reaches an engine. It stands for nothing in a text, and comes along with a copy out of a terminal. It is left out of the query, and a filter by a string that holds one is refused with `unsupported-feature`.
- A `Scout` that is disposed in the moment between an engine's answer and the caller's result refuses that result too.
- A schema or an `id` that throws rejects the search with a `validation` error, and an answer of the wrong shape with a `provider` error, each with the original as `cause`. They came out as they were thrown.
- The conformance suite passes an engine that refuses to browse, and fails an evaluating adapter that drops highlights or counts without the filter.

## @priemskiyyy/scout 0.1.1 - 2026-12-14

- Ships the `declare-indexes`, `build-searches`, `scout-lifecycle`, `write-adapter` and `test-searches` agent skills. `npx @tanstack/intent@latest install` adds guidance to load them to an agent config file.

## @priemskiyyy/scout 0.1.0 - 2026-10-30

- First release. One `Scout` per application over named `indexes`, each served by one of its `adapters`, and reached with `scout.index(name)`. An index without an adapter, an adapter without an index, and an adapter that serves sorts through its own configuration but misses one are refused at compile time and when the Scout is built.
- `index()` declares the portable contract and names no engine: the Standard Schema for its documents, the fields a search reads, filters, facets and highlights, facet value types, named sorts as fields and directions, and named profiles as the fields they search. "relevance" and "default" are built in.
- An immutable search builder with a typed filter AST. Operators follow each field's schema type, an empty query browses, and `page({ current, size })` moves and resizes a page, keeping what it leaves out.
- One `ScoutError` with a `code`: `configuration`, `unsupported-feature`, `validation`, `provider`, `aborted` or `disposed`. `execute()` rejects with it and never throws synchronously.
- The core owns what every adapter would otherwise repeat: name resolution, filter normalisation, the answer to a filter that matches nothing, cancellation and disposal that settle a search even when an engine never answers, error wrapping, page derivation and facet value decoding.
- Canonical query identity through `builder.key()`, including the adapter fingerprint, so two searches that mean the same thing share a cache entry and two that differ in anything that changes results do not.
- Results preserve uncertainty. A total is exact, estimated, a lower bound or unknown, a facet says whether it was exhaustive, and nothing fabricates a count or a page.
- Highlights are safe text parts rather than trusted HTML, and malformed highlight metadata degrades to plain text.
- An adapter is a plain object. It lists the provider options it writes itself as `reservedOptions`, and the core refuses a search that passes one. `@priemskiyyy/scout/adapter` has the helpers adapters build on, `@priemskiyyy/scout/mock` a controllable adapter for tests, and `@priemskiyyy/scout/testing` the conformance suite every adapter runs through a real `Scout`.

## @priemskiyyy/scout-tanstack-query 0.1.1 - 2026-12-14

- Ships the `query-searches` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.

## @priemskiyyy/scout-tanstack-query 0.1.0 - 2026-10-30

- First release. `queryOptions` and `infiniteQueryOptions` turn one search into plain TanStack Query options, so they drop into `useQuery`, `useInfiniteQuery`, `prefetchQuery` or `ensureQueryData` and can be spread over.
- The query key is the search's canonical identity, and the `signal` TanStack supplies reaches `execute`, so cancellation reaches the engine rather than only the cache.
- An infinite query keys on the search at page one with an `"infinite"` segment, so the page number stays a page parameter and never joins the key.
- A next page of `"unknown"`, which the core only reports for a page that came back full, advances the list.
- `flattenHits` returns one de-duplicated list keyed on `hit.id`, because page numbered pagination repeats a hit whenever the corpus shifts between two fetches.
- No caching, staleness or retry default is set here. Those belong to the application.
- Requires `@priemskiyyy/scout` 0.1.

## @priemskiyyy/scout-typesense 0.1.2 - 2026-12-27

- **Security.** A filter value that ends in a backslash no longer leaves its quotes. In a set, or beside another string filter, the value after it was read as filter syntax, so values chosen by a user could switch off the other filters of the search.
- **Security.** A value of which Typesense keeps no character, such as `---`, no longer switches a filter off. Inside of an `and` Typesense drops such a comparison without an error, so `notIn(["---", "b"])` beside another filter found `b` too. The adapter asks Typesense about a value without a plain letter or digit, in one small request beside the search and a second one when no document has the value, and refuses the search with `unsupported-feature` when the collection does not keep it.
- **Security.** A backtick inside a word is compared as the document has it on a field with a `locale`. Typesense divides the word there and the filter joined it, so `eq` did not find the document, and `neq` and `notIn` found what they should hide.
- **Security.** `eq` and `neq` send their value as a set. On a field with the `locale` `ja`, Typesense divides some values differently alone, such as `한국½`, so `eq` missed the document and `neq` showed it.
- **Security.** A filter by a value with a long word is exact, or refused with `unsupported-feature`. Typesense compares only 100 bytes of a word, so `eq` by a long address also found others that begin alike, and `neq` and `notIn` hid them. For a value with a word of 100 bytes or more the adapter reads that field of what Typesense finds, in one more request beside the search. It refuses when another value is among it, or when it is more than 250 documents.
- **Security.** On Typesense 27 and 28, `notIn` with numbers or with both booleans, and a negated range, hide what they should where every document of the collection matches. Those versions took such an exclusion for no filter at all, and found every document.
- A negated range finds what the range does not. `not(price.gt(5))` on a list field also found a list with a price above 5, and never found a document without a price.
- Filtering by an empty string is refused with `unsupported-feature`. Alone it was a `provider` error, and in a set Typesense ignored it in silence.
- `between` on a list field counts a document once. Typesense counted it for each value inside of the range, and the total was called exact.
- A facet list as long as `max_facet_values`, 10 unless you raise it, says `exhaustive: "unknown"`, and `false` when Typesense counted more values. It said `true`, also for a list that was cut.

## @priemskiyyy/scout-typesense 0.1.1 - 2026-12-14

- Ships the `typesense-adapter` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.

## @priemskiyyy/scout-typesense 0.1.0 - 2026-10-30

- First release. One Typesense collection behind the portable contract: an exact `filter_by` with its own escaping, `sort_by` from the index's sorts, `*` for a browse, one based pages, and per search highlight markers parsed into safe parts.
- A total is `"estimated"` when Typesense reports `search_cutoff`, and exact otherwise. A sampled facet is not exhaustive.
- Refuses a page over 250, a sort by more than three fields, a grouped search, and a provider option Scout writes itself.
- The client is injected, so this package imports no SDK at runtime, and the signal reaches it.
- Requires `@priemskiyyy/scout` 0.1 and `typesense` 3.

## @priemskiyyy/scout-algolia 0.1.1 - 2026-12-27

- With `restrictHighlightAndSnippetArrays`, a highlight of a list no longer names a wrong position, and with `replaceSynonymsInHighlight` one no longer claims to be the whole value.

## @priemskiyyy/scout-algolia 0.1.0 - 2026-12-14

- First release. Sorts are served by replicas, keyed by the index's sort names and checked against them at compile time and when the Scout is built.
- Totals follow `exhaustive.nbHits`, and the pages end at `paginationLimitedTo` while the total still counts every match.
- Refuses a page over 1000, the filters Algolia's boolean grammar rejects, and a provider option or profile parameter Scout writes itself.
- The client's own caches are bypassed unless `cache: true`, and highlight markers cannot be forged by a document.
- The client is injected, so this package imports no SDK at runtime. The Algolia client takes no signal, so an aborted search settles at once but may still run.
- Requires `@priemskiyyy/scout` 0.1 and `algoliasearch` 5.

## @priemskiyyy/scout-meilisearch 0.1.1 - 2026-12-27

- **Security.** A filter by a string longer than 464 bytes is refused with `unsupported-feature`. Meilisearch cuts a longer one in the index and not in the filter, so `neq` and `notIn` found the document they should hide, and `eq` found nothing. The character U+FEFF at either end counts too, which JavaScript trims and Meilisearch does not.
- Filtering by an empty string is refused with `unsupported-feature`. Meilisearch does not index one, so `eq` found nothing and `neq` found every document, those with an empty string too.

## @priemskiyyy/scout-meilisearch 0.1.0 - 2026-10-30

- First release. One Meilisearch index behind the portable contract, with `attributesToSearchOn` from the profile, `sort` from the index's sorts, one based pages in either page or offset mode, and safe highlight parts from per search markers.
- A total that reaches the index's `maxTotalHits` is a lower bound of what paging can reach, and offset mode's estimate is reported as estimated.
- Refuses a page larger than `maxTotalHits` and a provider option Scout writes itself.
- The index client is injected, so this package imports no SDK at runtime, and the signal reaches it.
- Requires `@priemskiyyy/scout` 0.1 and `meilisearch` 0.50 or newer.

## @priemskiyyy/scout-mongodb 0.1.1 - 2026-12-27

- **Security.** A filter by a string longer than 8189 characters is refused with `unsupported-feature`. MongoDB Search cuts a longer one in the index and not in the filter, so `neq` and `notIn` found the document they should hide.
- Requires `mongodb` 7.8 or newer within 7. Older drivers of that line have a known critical hole: the check of an SRV record can send the traffic of a database outside of the expected domain. If yours is older, update it first with `pnpm add mongodb@7`.

## @priemskiyyy/scout-mongodb 0.1.0 - 2026-10-30

- First release. One collection behind the portable contract through its MongoDB Search index. Each search is one aggregation pipeline: `$search` first, the query as `text` over the profile's fields, the filter as `compound` clauses that do not score, sorts in the stage's `sort`, and `$skip` and `$limit` pages.
- Totals, facets and highlights arrive on every row. A `lowerBound` count above 1000 is reported as a lower bound, and `exactTotals` asks for an exact count. Facets are not known to be exhaustive, and highlights arrive as parts, so there are no markers to forge.
- Refuses a string filter or facet on a field not listed in `tokens`, number and boolean facets, a set mixing value types, and any provider option Scout writes itself.
- The collection is injected, so the package imports no driver at runtime, and the signal reaches `aggregate`.
- Requires `@priemskiyyy/scout` 0.1 and `mongodb` 7.

## @priemskiyyy/scout-elasticsearch 0.1.1 - 2026-12-27

- `ignoreAbove: { brand: 256 }` tells the adapter which values the index leaves out, and a filter by a longer one is refused with `unsupported-feature`. Without it `neq` shows what it should hide.
- `page.next` never names a page that the adapter refuses. With pages of 30, page 333 offered page 334, which ends past the default window of 10,000, so an infinite list ended in an error.
- A highlight says `truncated: false` only when it carries the whole value. OpenSearch cuts the spaces around one, which is `"unknown"` now.

## @priemskiyyy/scout-elasticsearch 0.1.0 - 2026-10-30

- First release. One Elasticsearch index behind the portable contract: the filter as a JSON `bool` query, sorts, facets as terms aggregations, per search highlight markers parsed into safe parts, and pages that end at `max_result_window`, reported as `retrievable`.
- `keywords` names the exact field beside a text field, so equality, facets and sorts never compare analysed tokens.
- A total is a lower bound when Elasticsearch stopped counting, timed out or lost a shard. A facet is exhaustive only when nothing was left out or undercounted.
- Refuses a page past `max_result_window` and a provider option Scout writes itself.
- The client is injected, so this package imports no SDK at runtime, and the signal reaches it.
- Requires `@priemskiyyy/scout` 0.1 and `@elastic/elasticsearch` 9.

## @priemskiyyy/scout-opensearch 0.1.1 - 2026-12-27

- Aborting a running search, or disposing its `Scout`, no longer ends the Node process with an uncaught `RequestAbortedError`. The caller got the right answer, and the process died after it.
- `ignoreAbove: { brand: 256 }` tells the adapter which values the index leaves out, and a filter by a longer one is refused with `unsupported-feature`. Without it `neq` shows what it should hide.
- `page.next` never names a page that the adapter refuses. With pages of 30, page 333 offered page 334, which ends past the default window of 10,000, so an infinite list ended in an error.
- A highlight says `truncated: false` only when it carries the whole value. OpenSearch cuts the spaces around one, which is `"unknown"` now.

## @priemskiyyy/scout-opensearch 0.1.0 - 2026-10-30

- First release. The same translation over one OpenSearch index. The body goes under `body`, and `result.native` is the answer body without the transport's headers and meta.
- The client takes no signal, so an abort calls `abort()` on the request it returned and the search stops on the wire.
- Refuses a page past `max_result_window` and a provider option Scout writes itself.
- The client is injected, so this package imports no SDK at runtime.
- Requires `@priemskiyyy/scout` 0.1 and `@opensearch-project/opensearch` 3.

## @priemskiyyy/scout-orama 0.1.1 - 2026-12-14

- Ships the `orama-adapter` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.

## @priemskiyyy/scout-orama 0.1.0 - 2026-10-30

- First release. Answers a search from an in process Orama database, with no network round trip, in a browser, in React Native or on a server.
- Exact totals, real pagination, sorts by one field, and facets for `enum`, `boolean` and `string` properties with Orama's own truncation reported as `exhaustive`.
- A filter is translated only for the property kinds Orama matches by value, so `eq` means the same thing here as everywhere else in Scout. Highlights, number facets and sorts by several fields are refused.
- The application owns a corpus `revision` that joins the query identity, since nothing watches a local database.
- Requires `@priemskiyyy/scout` 0.1 and `@orama/orama` 3.

## @priemskiyyy/scout-http 0.1.1 - 2026-12-14

- Ships the `http-adapter` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.

## @priemskiyyy/scout-http 0.1.0 - 2026-10-30

- First release. Search your own backend through your own client: `http({ fingerprint, request })`. `request({ search, signal })` sends the portable search, whose `JSON.stringify` is its wire form, with the address, authentication, headers and retries your client already owns, and resolves with the backend's JSON body.
- `request` resolves with the answer typed as a `ScoutWireResponse`, which your client owns the way it owns the address, and validates first if its backend is untrusted. A `{ "refusal": { "message" } }` answer reaches the caller as `unsupported-feature`, and anything that fails otherwise is a `provider` error.
- A backend can say how far paging reaches with `retrievable`.
- No SDK and no runtime dependency.

## @priemskiyyy/scout-minisearch 0.1.2 - 2026-12-27

- A stored field named `score`, `terms`, `queryTerms` or `match` stays in the document, and can be filtered and sorted by. It was taken for MiniSearch's own.
- A sort by a boolean field orders the hits, `false` before `true` when ascending. It was ignored.

## @priemskiyyy/scout-minisearch 0.1.1 - 2026-12-14

- Ships the `minisearch-adapter` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.

## @priemskiyyy/scout-minisearch 0.1.0 - 2026-10-30

- First release. An in process MiniSearch index behind the portable contract, with exact totals over every match.
- Filtering is real: the portable filter becomes MiniSearch's own predicate, which runs over every match, and sorts run over the whole match set before a page is cut.
- An empty query browses through the `wildcard` option, from minisearch 7.2. Facets and highlights are refused rather than emulated.
- A `resolve` hook builds the document when `storeFields` does not hold every schema field, and the application owns a corpus `revision` that joins the query identity.
- Requires `@priemskiyyy/scout` 0.1 and `minisearch` 7.

## @priemskiyyy/scout-fuse 0.1.1 - 2026-12-14

- Ships the `fuse-adapter` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.

## @priemskiyyy/scout-fuse 0.1.0 - 2026-10-30

- First release. An injected Fuse.js 7.5 instance with portable filters and sorts over the complete match set and exact pagination.
- A profile over fewer keys than Fuse indexes becomes a Fuse logical query, and is refused where extended or token search cannot run one.
- Safe highlights from inclusive match ranges, including array paths and Unicode text. Facets are refused.
- Zero runtime dependencies; requires `@priemskiyyy/scout` 0.1 and Fuse.js 7.5.

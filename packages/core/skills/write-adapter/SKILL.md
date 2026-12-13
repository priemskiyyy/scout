---
name: write-adapter
description: "Use when writing a Scout adapter for a search engine, SDK or
  in-process index that has none (@priemskiyyy/scout,
  @priemskiyyy/scout/adapter, @priemskiyyy/scout/testing): the SearchAdapter
  object with name, native, fingerprint, search, reservedOptions, sorts,
  profiles and dispose; translating the normalised filter; refusing with
  unsupported-feature; mapping totals and facet exhaustiveness honestly;
  highlight markers with createHighlightMarkers and splitHighlight;
  matchesFilter for an in-process engine; and passing the testSearchAdapter
  conformance suite. For a JSON endpoint you own, use @priemskiyyy/scout-http
  (http-adapter) instead."
metadata:
  purpose: "Teach how to map one engine onto Scout's adapter contract and nothing more: translate the resolved request, refuse what the engine cannot express, report what the engine admitted about counts, and prove it with the shared conformance suite."
  type: core
  library: "@priemskiyyy/scout"
  library_version: "0.1.0"
sources:
  - src/types/SearchAdapter.ts
  - src/types/AdapterSearchRequest.ts
  - src/types/AdapterSearchResponse.ts
  - src/utils/createHighlightMarkers.ts
  - src/utils/splitHighlight.ts
  - src/utils/matchesFilter.ts
  - src/testing/testSearchAdapter.ts
  - src/utils/internal/executeSearch.ts
  - priemskiyyy/scout:docs/writing-an-adapter.md
  - priemskiyyy/scout:docs/highlights.md
requires:
  - declare-indexes
---

# Writing an adapter

Read declare-indexes first: the conformance suite runs an adapter against an index declaration.

If the backend is your own HTTP endpoint, stop here and use `@priemskiyyy/scout-http` (`@priemskiyyy/scout-http#http-adapter`): your client keeps the transport, and the endpoint answers a ready-made wire format. Write an adapter when the engine is in process or behind a vendor SDK.

An adapter is a plain object that translates one resolved request onto one engine and maps one answer back. The core owns everything around it: name resolution, filter normalisation, a filter that matches nothing, cancellation, disposal, wrapping errors, page derivation, facet decoding, document validation and query identity.

## Setup

```ts
// src/arrayAdapter.ts
import { ScoutError } from "@priemskiyyy/scout";
import type { AdapterSort, SearchAdapter } from "@priemskiyyy/scout";
import { matchesFilter } from "@priemskiyyy/scout/adapter";

type Document = Readonly<Record<string, unknown>>;

const getText = (document: Document, field: string) => {
  const value = document[field];

  if (Array.isArray(value)) {
    return value.join(" ").toLowerCase();
  }

  return typeof value === "string" ? value.toLowerCase() : "";
};

const compare = (sort: AdapterSort, left: Document, right: Document) => {
  for (const { field, direction } of sort.by) {
    const a = left[field];
    const b = right[field];
    const order = direction === "asc" ? 1 : -1;

    if (typeof a === "number" && typeof b === "number" && a !== b) {
      return (a - b) * order;
    }

    if (typeof a === "string" && typeof b === "string" && a !== b) {
      return a.localeCompare(b) * order;
    }
  }

  return 0;
};

export const arrayAdapter = ({
  documents,
  revision,
}: {
  documents: () => readonly Document[];
  revision: () => number;
}): SearchAdapter<null, never, null, null> => ({
  name: "array",
  native: null,
  fingerprint: () => `array:${revision()}`,
  search: (request) => {
    if (request.facets.length > 0) {
      throw new ScoutError({
        code: "unsupported-feature",
        message: "The array adapter keeps no facet index.",
      });
    }

    if (request.highlights.length > 0) {
      throw new ScoutError({
        code: "unsupported-feature",
        message: "The array adapter reports no match positions.",
      });
    }

    const terms = request.query.toLowerCase().split(/\s+/u).filter(Boolean);

    const matches = documents().filter(
      (document) =>
        matchesFilter(request.filter, document) &&
        terms.every((term) =>
          request.searchable.some((field) =>
            getText(document, field).includes(term),
          ),
        ),
    );

    const { sort } = request;
    const ordered =
      sort === null
        ? matches
        : [...matches].sort((left, right) => compare(sort, left, right));

    const start = (request.page.current - 1) * request.page.size;

    return {
      hits: ordered
        .slice(start, start + request.page.size)
        .map((document) => ({ document, highlights: {}, native: null })),
      total: { value: matches.length, accuracy: "exact", scope: "matches" },
      facets: {},
      took: null,
      native: null,
    };
  },
});
```

This in-process adapter holds every match, so it may filter and sort all of them before cutting a page, and its total is exact. It reads the corpus through `documents()` on every search and calls `revision()` whenever a query key is built: a corpus copied at creation answers from the old documents forever, and a fingerprint without the revision lets every cache keyed on `search.key()` keep serving answers computed from the old corpus.

| Member                        | Meaning                                                                                                               |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `name`                        | Names the engine in messages                                                                                          |
| `native`                      | The injected client, handed back as `scout.index(name).native`                                                        |
| `fingerprint()`               | What decides results without being in the request: a collection, a replica map, a corpus revision. Never a credential |
| `search(request, { signal })` | Translates one request and maps one answer, synchronously or as a promise                                             |
| `reservedOptions`             | Provider option keys the adapter writes itself; the core refuses a search that sets one                               |
| `sorts`                       | Sort configuration keyed by the index's sort names, for an engine that serves sorts from its own setup                |
| `profiles`                    | Engine tuning keyed by the index's profile names                                                                      |
| `dispose()`                   | Releases what the adapter itself owns, never the injected client                                                      |

## Core Patterns

### Translate a remote request

```ts
import { ScoutError } from "@priemskiyyy/scout";
import type {
  AdapterSearchRequest,
  HighlightFragment,
  SearchAdapter,
  SearchTotal,
} from "@priemskiyyy/scout";
import {
  createHighlightMarkers,
  splitHighlight,
} from "@priemskiyyy/scout/adapter";

type EngineParameters = {
  q: string;
  fields: string[];
  offset: number;
  limit: number;
  preTag: string;
  postTag: string;
  highlight: string[];
  typoTolerance?: number;
};

type EngineResponse = {
  hits: { source: unknown; snippets: Record<string, string> }[];
  count: number;
  countIsEstimate: boolean;
  tookMs?: number;
};

export type EngineClient = {
  search: (
    collection: string,
    parameters: EngineParameters,
    options: { signal: AbortSignal },
  ) => Promise<EngineResponse>;
};

export type EngineSearchOptions = Pick<EngineParameters, "typoTolerance">;

const MAX_PAGE_SIZE = 100;

const RESERVED_OPTIONS = [
  "q",
  "fields",
  "offset",
  "limit",
  "preTag",
  "postTag",
  "highlight",
];

const getTotal = (response: EngineResponse): SearchTotal => ({
  value: response.count,
  accuracy: response.countIsEstimate ? "estimated" : "exact",
  scope: "matches",
});

const getParameters = (
  request: AdapterSearchRequest<EngineSearchOptions>,
  preTag: string,
  postTag: string,
): EngineParameters => ({
  ...request.provider,
  q: request.query,
  fields: [...request.searchable],
  offset: (request.page.current - 1) * request.page.size,
  limit: request.page.size,
  preTag,
  postTag,
  highlight: [...request.highlights],
});

export const engine = ({
  client,
  collection,
}: {
  client: EngineClient;
  collection: string;
}): SearchAdapter<
  EngineClient,
  EngineSearchOptions,
  EngineResponse["hits"][number],
  EngineResponse
> => ({
  name: "engine",
  native: client,
  fingerprint: () => collection,
  reservedOptions: RESERVED_OPTIONS,
  search: async (request, { signal }) => {
    if (request.page.size > MAX_PAGE_SIZE) {
      throw new ScoutError({
        code: "unsupported-feature",
        message: `Engine returns at most ${MAX_PAGE_SIZE} hits a page.`,
      });
    }

    if (request.filter !== null || request.sort !== null) {
      throw new ScoutError({
        code: "unsupported-feature",
        message: "This sketch translates no filters or sorts.",
      });
    }

    if (request.facets.length > 0) {
      throw new ScoutError({
        code: "unsupported-feature",
        message: "This sketch requests no facets.",
      });
    }

    const markers = createHighlightMarkers();

    const response = await client.search(
      collection,
      getParameters(request, markers.open, markers.close),
      { signal },
    );

    return {
      hits: response.hits.map((hit) => ({
        document: hit.source,
        highlights: Object.fromEntries(
          request.highlights.map((field): [string, HighlightFragment[]] => {
            const snippet = hit.snippets[field];

            if (snippet === undefined) {
              return [field, []];
            }

            return [
              field,
              [
                {
                  path: [field],
                  parts: splitHighlight(snippet, markers),
                  truncated: "unknown",
                },
              ],
            ];
          }),
        ),
        native: hit,
      })),
      total: getTotal(response),
      facets: {},
      took: response.tookMs ?? null,
      native: response,
    };
  },
});
```

Decide each mapping before writing it, in this order:

- **Cancellation.** Pass `signal` to the SDK when it accepts one; when it does not, say in the README that an abort stops Scout waiting while the engine may still run and bill. The core settles the caller either way.
- **Page numbering.** `request.page.current` is one-based: subtract one for a zero-based engine, or send `(current - 1) * size` as an offset.
- **Accuracy.** Map the field where the engine admits guessing onto `SearchTotal`: `"estimated"` for an approximation, `"lower-bound"` for a capped count, `{ accuracy: "unknown", scope: "unknown" }` when it reports nothing. An engine that pages no further than a window keeps `scope: "matches"` and returns `retrievable`; the core ends the pages there.
- **Refusals.** Throw `unsupported-feature` from `search` before anything is sent, with the limit in the message.
- **Provider options.** Type them as the engine's parameters minus what the adapter writes, and list those keys in `reservedOptions` for JavaScript callers.

### Translate the filter tree as the core hands it over

The filter is `null` when nothing is filtered out, and never reaches the adapter when it can match nothing. Every group has at least two members and none of its own kind, set operands are sorted and de-duplicated, and each comparison carries its operator's value type, so a translator reads operands and never checks them. Escape every string value: the conformance suite sends `a"b\c:d`. Map `eq` to the engine's exact equality, never a token match, and push a negation down where the engine cannot negate a group. Refuse a tree or a field the engine cannot express with `unsupported-feature`, and a value it cannot encode with `configuration`. The AST spells the set negation `"not-in"`.

### Leave page metadata and facet values to the core

Return hits, a total, the facets the engine sent keyed by requested field (values exactly as the engine encoded them, `exhaustive` as the engine reported or `"unknown"`), `took` in milliseconds or `null`, and the raw response as `native`. The core derives `page.next` and `page.previous`, decodes facet values to the declared types, validates documents and derives `hit.id`. A `ScoutError` you throw reaches the caller unchanged; anything else becomes `provider` with your error on `cause`, or `aborted` and `disposed` when that is why it failed.

### Prove it with the conformance suite

```ts
// src/arrayAdapter.test.ts
import { index } from "@priemskiyyy/scout";
import { testSearchAdapter } from "@priemskiyyy/scout/testing";
import { z } from "zod";
import { arrayAdapter } from "src/arrayAdapter";

const Product = z.object({
  id: z.string(),
  name: z.string(),
  brand: z.string(),
  price: z.number(),
});

const documents = [
  { id: "1", name: "Trail shoe", brand: "Nimbus", price: 120 },
  { id: "2", name: "Road shoe", brand: "Nimbus", price: 90 },
  { id: "3", name: "Hiking shoe", brand: "Summit", price: 180 },
  { id: "4", name: "Rain jacket", brand: "Summit", price: 240 },
];

const products = index({
  schema: Product,
  id: (product) => product.id,
  searchable: ["name", "brand"],
  filterable: ["brand", "price"],
  sorts: { priceAsc: { price: "asc" } },
});

testSearchAdapter({
  name: "array",
  index: products,
  createAdapter: () =>
    arrayAdapter({ documents: () => documents, revision: () => 1 }),
  evaluates: true,
  fixtures: {
    query: "shoe",
    equality: { field: "brand", value: "Nimbus" },
    range: { field: "price", min: 100, max: 200 },
  },
});
```

Call `testSearchAdapter` at the top level of a vitest file. Every search goes through a real `Scout`, so the adapter meets requests the core resolved and its answers pass the core's validation and facet decoding. The suite checks the name, a fingerprint without a secret, an honest total, paging, browsing, the portable filters and escaping, and every declared facet, highlight, sort and profile, each served or refused with `unsupported-feature`. The query must match at least two documents, and the equality value and the range must each match some documents but not all. Pass `evaluates: true` only when the engine (or its fake) really evaluates searches; against a fake that only records requests, assert the translated requests in the adapter's own tests instead.

## Common Mistakes

### CRITICAL: Emulating a feature over the returned page

Filtering, sorting or counting facets over the page a remote engine returned produces results and totals that look right and are wrong, invisibly. Refuse with `unsupported-feature`. Only an engine that holds every match in process may filter and sort all of them before paging. Source: docs/writing-an-adapter.md#decide-the-mapping-before-you-write-it.

### HIGH: Fixed highlight tags or returned markup

Asking the engine for `<em>` lets a document that contains `<em>` forge a match, and slicing by UTF-8 byte offsets corrupts non-ASCII text. Mint markers per search with `createHighlightMarkers()` and split with `splitHighlight()`; parts never carry markup. Source: docs/highlights.md#a-document-cannot-forge-a-match.

### HIGH: Fabricating an exact total

Reporting `hits.length`, or `"exact"` for a capped or estimated count, makes `page.next` and "N results" lie. Report what the engine said, or `{ accuracy: "unknown", scope: "unknown" }`. Source: src/types/SearchTotal.ts.

### HIGH: Unescaped values and token equality

Interpolating a string into a filter expression lets a value change the expression's meaning, and a token-matching operator makes `eq("red")` also match "dark red". Escape every value and use exact equality, or refuse the field. Source: docs/writing-an-adapter.md#translating-a-filter.

### HIGH: A credential, or no revision, in the fingerprint

The fingerprint reaches cache keys, logs and devtools, and the suite fails one that binds a name like `apiKey` or `token` to a value. A local engine whose fingerprint lacks the corpus revision serves the old corpus from every cache. Source: docs/writing-an-adapter.md#fingerprint.

### MEDIUM: Owning the client

Importing the SDK at runtime ties the package to one SDK build and platform; type the client structurally and pin it to the real types in a `*.contracts.ts` file. Closing the injected client in `dispose` breaks the application that still uses it. The factory stays cold: creating the adapter calls nothing on the client. Source: docs/writing-an-adapter.md#the-sdk-is-injected-never-imported.

## Completion

- The conformance suite passes, with `evaluates: true` for an in-process engine or a fake that evaluates.
- The adapter's own tests pin the exact requests it sends, escaping against hostile values, page translation, accuracy mapping, every refusal with nothing sent, and that creating the adapter calls nothing on the client.
- The README opens with a mapping table: what each portable feature becomes, what is refused and why, and whether an abort stops the request on the wire.

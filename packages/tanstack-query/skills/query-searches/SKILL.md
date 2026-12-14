---
name: query-searches
description: "Use when fetching Scout searches through TanStack Query
  (@priemskiyyy/scout-tanstack-query) in React, React Native, Vue, Solid or
  Svelte: queryOptions(search) and infiniteQueryOptions(search) with useQuery,
  useInfiniteQuery, createQuery, prefetchQuery or ensureQueryData; deriving
  the search from component state instead of copying results in an effect;
  infinite scroll with flattenHits and page.next 'unknown'; search as you
  type with debounce and enabled; staleTime and retry choices; wrapping
  queryFn without losing the signal; invalidating the ['scout'] prefix; and
  sort names read from a URL."
metadata:
  purpose: "Teach how to let TanStack Query observe a Scout search derived from state, so results, cancellation, caching and paging come from the query instead of copied values and hand-built keys."
  type: composition
  library: "@priemskiyyy/scout-tanstack-query"
  library_version: "0.1.0"
sources:
  - src/queryOptions.ts
  - src/infiniteQueryOptions.ts
  - src/flattenHits.ts
  - priemskiyyy/scout:docs/tanstack-query.md
  - priemskiyyy/scout:docs/recipes.md
  - priemskiyyy/scout:docs/pagination.md
  - priemskiyyy/scout:docs/internals/query-identity.md
requires:
  - "@priemskiyyy/scout#build-searches"
---

# Searching through TanStack Query

Read `@priemskiyyy/scout#build-searches` first: every option object here is built from a search builder.

`queryOptions(search)` returns `{ queryKey: search.key(), queryFn: ({ signal }) => search.execute({ signal }) }` and nothing else. The key is the search's canonical identity, so equivalent searches share a cache entry, and TanStack's signal reaches the engine. Building a search sends nothing, so derive it from state on every render and let the query observe it.

## Setup

```tsx
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { queryOptions } from "@priemskiyyy/scout-tanstack-query";
import { useState } from "react";
import { scout } from "src/search";

const queryClient = new QueryClient();

const searchProducts = (text: string, inStockOnly: boolean) => {
  const search = scout.index("products").search(text).facets("brand");

  return inStockOnly
    ? search.where((product) => product.inStock.eq(true))
    : search;
};

type ProductResult = Awaited<
  ReturnType<ReturnType<typeof searchProducts>["execute"]>
>;

type ProductHitsProps = { result: ProductResult | undefined };

const ProductHits = ({ result }: ProductHitsProps) => (
  <ul>
    {result?.hits.map((hit) => (
      <li key={hit.id}>{hit.document.name}</li>
    ))}
  </ul>
);

const ProductSearch = () => {
  const [text, setText] = useState("");
  const [inStockOnly, setInStockOnly] = useState(false);

  const { data, error, isFetching } = useQuery({
    ...queryOptions(searchProducts(text, inStockOnly)),
    staleTime: 30_000,
  });

  return (
    <div aria-busy={isFetching}>
      <input value={text} onChange={(event) => setText(event.target.value)} />
      <label>
        <input
          type="checkbox"
          checked={inStockOnly}
          onChange={(event) => setInStockOnly(event.target.checked)}
        />
        In stock
      </label>
      {error === null ? null : <p>{error.message}</p>}
      <ProductHits result={data} />
    </div>
  );
};

export const App = () => (
  <QueryClientProvider client={queryClient}>
    <ProductSearch />
  </QueryClientProvider>
);
```

`data` keeps every type the index gave it: `data.facets.brand` exists because the search asked for it. A child component names that type from the function that builds the search, as `ProductResult` does, instead of restating it by hand. The package re-exports no hook and sets no `staleTime`, `gcTime`, `retry` or refetch policy; it only needs `@tanstack/query-core` 5 as a peer, so the same options work with every TanStack Query adapter. For a `QueryClient` per session or per server request, read `@priemskiyyy/scout#scout-lifecycle`.

## Core Patterns

### Derive the search; never copy the result

The search is a pure function of state: text, filters, sort, page size. Rebuild it from state on every render, hand it to the query, and read `data`. No `useMemo` is needed: TanStack finds the cache entry by hashing the key's contents, and `queryOptions` calls `key()`, which returns a new array, on every render anyway. A state change produces a new key; TanStack aborts the superseded fetch through the signal and serves cached keys instantly. In Vue, Solid and Svelte the search lives in a `computed`, a `createMemo` or a getter so the query re-reads it: see [frameworks](references/frameworks.md).

### Page through results with an infinite query

```tsx
import { useInfiniteQuery } from "@tanstack/react-query";
import {
  flattenHits,
  infiniteQueryOptions,
} from "@priemskiyyy/scout-tanstack-query";
import { scout } from "src/search";

type ProductListProps = { text: string };

export const ProductList = ({ text }: ProductListProps) => {
  const query = useInfiniteQuery({
    ...infiniteQueryOptions(
      scout.index("products").search(text).page({ size: 20 }),
    ),
    staleTime: 30_000,
  });

  const hits = flattenHits(query.data);

  const handleEndReached = () => {
    if (query.hasNextPage && !query.isFetchingNextPage) {
      query.fetchNextPage();
    }
  };

  return (
    <ul onScroll={handleEndReached}>
      {hits.map((hit) => (
        <li key={hit.id}>{hit.document.name}</li>
      ))}
    </ul>
  );
};
```

The page is the page parameter, so the key is built from the search at page 1 with `"infinite"` after the namespace: `["scout", "infinite", "products", "<canonical request>"]`. One entry holds the whole list and never collides with a `useQuery` over the same search. `getNextPageParam` follows `page.next`, and on `"unknown"` (a full page the engine would not count past) asks for `current + 1`; the cost is at most one empty request. `flattenHits` returns a new array of hits de-duplicated by `hit.id`, first occurrence kept, because documents indexed between fetches shift page windows. It never touches `query.data.pages`, which the cache shares with every consumer, and it returns `[]` for `undefined`. The list only maps the hits into rows, so calling it on every render needs no `useMemo`. `fetchNextPage()` is called plainly because its promise never rejects without `throwOnError`: a failed page lands in `error`.

### Search as you type

```tsx
import { useQuery } from "@tanstack/react-query";
import { queryOptions } from "@priemskiyyy/scout-tanstack-query";
import { useEffect, useState } from "react";
import { scout } from "src/search";

export const useProductSuggestions = (text: string) => {
  const [debounced, setDebounced] = useState(text);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(text), 200);

    return () => clearTimeout(timer);
  }, [text]);

  const query = useQuery({
    ...queryOptions(
      scout
        .index("products")
        .search(debounced)
        .profile("autocomplete")
        .highlight("name")
        .page({ size: 8 }),
    ),
    enabled: debounced.length > 0,
    staleTime: 60_000,
  });

  return { ...query, isBehind: debounced !== text || query.isFetching };
};
```

The effect here runs a timer that debounces an input value; it never touches results, and its cleanup clears exactly the timer it set. An empty query browses the whole index, so `enabled` decides whether an empty box shows the catalogue or nothing. `isFetching` alone is `false` during the debounce window, when what is on screen is already behind, so `isBehind` also compares `debounced` with `text`. On an engine that bills per query and cannot cancel (Algolia), an aborted keystroke still runs, so the debounce interval is a cost decision.

### Load on the server or in a route loader

```ts
import { queryOptions } from "@priemskiyyy/scout-tanstack-query";
import type { QueryClient } from "@tanstack/react-query";
import { scout } from "src/search";

export const loadProducts = (queryClient: QueryClient, text: string) =>
  queryClient.ensureQueryData({
    ...queryOptions(scout.index("products").search(text).facets("brand")),
    staleTime: 30_000,
  });
```

The options are plain, so `prefetchQuery`, `ensureQueryData` and `fetchQuery` take them unchanged. A component that builds the same search reads the same entry: facet and highlight names are sorted into the key, while repeated `where` calls keep their order.

### Invalidate by prefix

```ts
import type { QueryClient } from "@tanstack/react-query";

export const refreshProductSearches = (queryClient: QueryClient) =>
  Promise.all([
    queryClient.invalidateQueries({ queryKey: ["scout", "products"] }),
    queryClient.invalidateQueries({
      queryKey: ["scout", "infinite", "products"],
    }),
  ]);
```

Every Scout key starts with `"scout"`, so `{ queryKey: ["scout"] }` reaches every search, and the index name reaches one index's single and infinite queries. For an in-process engine (Orama, MiniSearch, Fuse.js), bumping the adapter's `revision` changes the keys built after the write, so other cached searches are never served stale later; a query already on screen keeps its key until its component renders again, so invalidate after the write to refresh it at once.

### Choose `staleTime` and `retry` deliberately

```ts
import { ScoutError } from "@priemskiyyy/scout";
import { QueryClient } from "@tanstack/react-query";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (failureCount, error: ScoutError | Error) => {
        if (error instanceof ScoutError && error.code !== "provider") {
          return false;
        }

        return failureCount < 3;
      },
    },
  },
});
```

`staleTime` 0 refetches on every mount and window focus, far more often than an index changes. Only `provider` failures can succeed on retry; a refusal (`unsupported-feature`), `configuration` or `validation` answers the same every time, and `aborted` or `disposed` was deliberate. Every Scout failure arrives in `query.error` as a `ScoutError`, because `execute()` rejects rather than returning an error value.

## Common Mistakes

### HIGH: Copying results into state from an effect

Wrong:

```tsx
import { useEffect, useState } from "react";
import { scout } from "src/search";

type ProductSearchProps = { text: string };

export const ProductSearch = ({ text }: ProductSearchProps) => {
  const [names, setNames] = useState<string[]>([]);

  useEffect(() => {
    scout
      .index("products")
      .search(text)
      .execute()
      .then((result) => setNames(result.hits.map((hit) => hit.document.name)));
  }, [text]);

  return <p>{names.join(", ")}</p>;
};
```

Correct:

```tsx
import { useQuery } from "@tanstack/react-query";
import { queryOptions } from "@priemskiyyy/scout-tanstack-query";
import { scout } from "src/search";

const searchProducts = (text: string) => scout.index("products").search(text);

type ProductResult = Awaited<
  ReturnType<ReturnType<typeof searchProducts>["execute"]>
>;

type ProductNamesProps = { result: ProductResult | undefined };

const ProductNames = ({ result }: ProductNamesProps) => (
  <p>{result?.hits.map((hit) => hit.document.name).join(", ")}</p>
);

type ProductSearchProps = { text: string };

export const ProductSearch = ({ text }: ProductSearchProps) => {
  const { data } = useQuery({
    ...queryOptions(searchProducts(text)),
    staleTime: 30_000,
  });

  return <ProductNames result={data} />;
};
```

The effect has no signal, so a slow answer for "bo" can land after "boots" and overwrite it; it caches nothing, drops errors and refetches on every remount. Source: docs/tanstack-query.md#what-queryoptions-actually-returns.

### HIGH: Writing the query key by hand

`useQuery({ queryKey: ["products", text], queryFn: () => search.execute() })` leaves out filters, sort, profile, facets, page, provider options and the adapter fingerprint, so two different searches share an entry and render each other's results, and no signal reaches the engine. Spread `queryOptions(search)` and add only policy (`staleTime`, `enabled`, `placeholderData`). Source: docs/internals/query-identity.md.

### HIGH: Wrapping `queryFn` without forwarding the signal

When adding a second abort source or logging, keep `({ signal }) => options.queryFn({ signal })`, or combine signals with `AbortSignal.any`. A wrapper that calls `search.execute()` without the signal keeps superseded requests running and lets them settle into the cache. Source: src/queryOptions.ts.

### HIGH: Stitching pages together in state

Incrementing a page number in state and appending each `useQuery` result to an array duplicates hits when the window shifts, loses the list on remount and keeps no cache. Use `infiniteQueryOptions`, `fetchNextPage` and `flattenHits`. Source: docs/recipes.md#de-duplicate-after-flattening.

### HIGH: Building options once in Vue, Solid or Svelte

`useQuery(queryOptions(search.value))` in Vue, or options computed outside the tracked function in Solid and Svelte, captures the first search: the query never sees later input. Pass a `computed`, an accessor or a getter. Source: references/frameworks.md.

### MEDIUM: Casting a URL value into `.sort()`

`.sort(params.get("sort") as "priceAsc")` compiles, but an unknown value makes `queryOptions` throw `configuration` during render, because it calls `search.key()` while building the options. Narrow against the declaration first: `Object.hasOwn(products.sorts, value)` holds for `"relevance"` and every declared sort. Source: src/queryOptions.ts.

### MEDIUM: Memoizing the search to keep the key stable

`useMemo(() => products.search(text), [text])` keeps nothing stable that TanStack Query reads. It finds the entry by hashing the key's contents, and `queryOptions` calls `key()`, which resolves the search into a new array, on every render. Build the search inline from state. Source: src/queryOptions.ts.

### MEDIUM: Flattening in render where the array's identity matters

`flattenHits(query.data)` returns a new array on every render. Mapping it into rows does not care, but an effect that depends on it re-runs every render and a virtualiser keyed on it starts over. There, run it as `select: (data) => flattenHits(data)`: TanStack passes the result through structural sharing and keeps the previous array while the hits are the same objects. Source: src/flattenHits.ts.

## Completion

- No component calls `execute()`; each search reaches TanStack Query through `queryOptions` or `infiniteQueryOptions`.
- No query key is written by hand, and every custom `queryFn` forwards the signal.
- Infinite lists render `flattenHits` keyed on `hit.id`, and `staleTime` and `retry` are set on purpose.
- Changing any input (text, filter, sort, page size) shows its own cached results instantly on return.

## References

- Read [frameworks](references/frameworks.md) before using Scout with Vue Query, Solid Query or Svelte Query.

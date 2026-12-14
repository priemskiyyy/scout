---
name: query-searches
description: "Use when showing Scout results with TanStack Query through
  @priemskiyyy/scout-tanstack-query in React, React Native, Vue, Solid or
  Svelte: building query options from a search, deriving the search from
  component state, infinite scroll and load more, search as you type with a
  debounce, loading on the server or in a route loader, refreshing results
  after a write, choosing staleTime and retry, wrapping queryFn, or reading a
  sort name from the URL. Not for building the search itself
  (@priemskiyyy/scout#build-searches) or deciding where the QueryClient lives
  (@priemskiyyy/scout#scout-lifecycle)."
metadata:
  purpose: "Teach how to let TanStack Query observe a Scout search derived from state, so results, cancellation, caching and paging come from the query instead of copied values and hand-built keys."
  type: composition
  library: "@priemskiyyy/scout-tanstack-query"
  library_version: "0.1.1"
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

## Rules

- Build the search from state on every render and spread `queryOptions(search)` into the query, and never copy results into state (see Setup).
- Never write a query key by hand, and forward the signal in any custom `queryFn` (see Common Mistakes).
- Page with an infinite query and `flattenHits`, never by stitching pages in state (see Page through results with an infinite query).
- In Vue, Solid and Svelte, produce the options inside a `computed`, an accessor or a getter (see [frameworks](references/frameworks.md)).
- Set `staleTime` and `retry` on purpose, and retry only `provider` errors (see Choose staleTime and retry deliberately).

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

- `data` keeps every type the index gave it: `data.facets.brand` exists because the search asked for it. A child component names that type from the function that builds the search, as `ProductResult` does, instead of restating it by hand.
- The search is a pure function of state, such as the text, filters, sort and page size. Rebuild it on every render, hand it to the query, and read `data`. No `useMemo` is needed: TanStack finds the cache entry by hashing the key's contents, and `queryOptions` calls `key()`, which returns a new array, on every render anyway.
- A state change produces a new key. TanStack aborts the superseded fetch through the signal and serves cached keys instantly. In Vue, Solid and Svelte the search lives in a `computed`, a `createMemo` or a getter so the query re-reads it, as [frameworks](references/frameworks.md) shows.
- The package re-exports no hook and sets no cache, retry or refetch policy. It only needs `@tanstack/query-core` 5 as a peer, so the same options work with every TanStack Query adapter. For a `QueryClient` per session or per server request, read `@priemskiyyy/scout#scout-lifecycle`.

## Core Patterns

### Page through results with an infinite query

Use this for infinite scroll or a load more button.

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

- The page is the page parameter, so the key is built from the search at page 1, with `"infinite"` after the namespace: `["scout", "infinite", "products", "<canonical request>"]`. One entry holds the whole list and never collides with a `useQuery` over the same search.
- `getNextPageParam` follows `page.next`. On `"unknown"`, a full page the engine would not count past, it asks for `current + 1`, which costs at most one empty request.
- `flattenHits` returns a new array of hits de-duplicated by `hit.id`, keeping the first occurrence, because documents indexed between fetches shift page windows. It never touches `query.data.pages`, which the cache shares with every consumer, and it returns `[]` for `undefined`.
- The list only maps the hits into rows, so calling `flattenHits` on every render needs no `useMemo`. `fetchNextPage()` is called plainly, because its promise never rejects without `throwOnError`: a failed page lands in `error`.

### Search as you type

Use this for a search box that queries while the user types.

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

- The effect runs a timer that debounces an input value. It never touches results, and its cleanup clears exactly the timer it set.
- An empty query browses the whole index, so `enabled` decides whether an empty box shows the catalogue or nothing.
- `isFetching` alone is `false` during the debounce window, when what is on screen is already behind. So `isBehind` also compares `debounced` with `text`.
- On an engine that bills per query and cannot cancel, such as Algolia, an aborted keystroke still runs, so the debounce interval is a cost decision.

### Load on the server or in a route loader

Use this to prefetch results before a screen renders.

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

- The options are plain, so `prefetchQuery`, `ensureQueryData` and `fetchQuery` take them unchanged.
- A component that builds the same search reads the same entry: facet and highlight names are sorted into the key, while repeated `where` calls keep their order.

### Invalidate by prefix

Use this after a write changes what searches would return.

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

- Every Scout key starts with `"scout"`, so `{ queryKey: ["scout"] }` reaches every search, and the index name reaches one index's single and infinite queries.
- For an in-process engine such as Orama, MiniSearch or Fuse.js, bumping the adapter's `revision` changes the keys built after the write, so other cached searches are never served stale later.
- A query already on screen keeps its key until its component renders again, so invalidate after the write to refresh it at once.

### Choose `staleTime` and `retry` deliberately

Use this when creating the application's `QueryClient`.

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

- A `staleTime` of 0 refetches on every mount and window focus, far more often than an index changes.
- Only `provider` failures can succeed on a retry. A refusal with `unsupported-feature`, a `configuration` error or a `validation` error answers the same every time.
- An `aborted` or `disposed` error was deliberate.
- Every Scout failure arrives in `query.error` as a `ScoutError`, because `execute()` rejects rather than returning an error value.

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
import { ProductHits } from "src/ProductHits";
import { scout } from "src/search";

type ProductSearchProps = { text: string };

export const ProductSearch = ({ text }: ProductSearchProps) => {
  const products = scout.index("products");
  const { data } = useQuery(queryOptions(products.search(text)));

  return <ProductHits result={data} />;
};
```

The effect has no signal, so a slow answer for "bo" can land after "boots" and overwrite it; it caches nothing, drops errors and refetches on every remount. Source: docs/tanstack-query.md#what-queryoptions-actually-returns.

### HIGH: Writing the query key by hand

Wrong:

```tsx
import { useQuery } from "@tanstack/react-query";
import { scout } from "src/search";

export const useProducts = (text: string) =>
  useQuery({
    queryKey: ["products", text],
    queryFn: () => scout.index("products").search(text).execute(),
  });
```

Correct:

```tsx
import { useQuery } from "@tanstack/react-query";
import { queryOptions } from "@priemskiyyy/scout-tanstack-query";
import { scout } from "src/search";

export const useProducts = (text: string) =>
  useQuery({
    ...queryOptions(scout.index("products").search(text)),
    staleTime: 30_000,
  });
```

A hand-written key leaves out filters, sort, profile, facets, page, provider options and the adapter fingerprint, so two different searches share an entry and render each other's results, and no signal reaches the engine. Spread `queryOptions(search)` and add only policy: `staleTime`, `enabled` or `placeholderData`. Source: docs/internals/query-identity.md.

### HIGH: Wrapping `queryFn` without forwarding the signal

Wrong:

```ts
import { queryOptions } from "@priemskiyyy/scout-tanstack-query";
import { scout } from "src/search";

const search = scout.index("products").search("boots");

export const loggedOptions = {
  ...queryOptions(search),
  queryFn: () => {
    console.info("Searching products");
    return search.execute();
  },
};
```

Correct:

```ts
import { queryOptions } from "@priemskiyyy/scout-tanstack-query";
import { scout } from "src/search";

const options = queryOptions(scout.index("products").search("boots"));

export const loggedOptions = {
  ...options,
  queryFn: ({ signal }: { signal: AbortSignal }) => {
    console.info("Searching products");
    return options.queryFn({ signal });
  },
};
```

A wrapper that calls `search.execute()` without the signal keeps superseded requests running and lets them settle into the cache. When adding logging or a second abort source, keep `({ signal }) => options.queryFn({ signal })`, or combine signals with `AbortSignal.any`. Source: src/queryOptions.ts.

### HIGH: Stitching pages together in state

Wrong:

```ts
import { scout } from "src/search";

export const appendNextPage = async (
  text: string,
  page: number,
  shown: unknown[],
) => {
  const result = await scout
    .index("products")
    .search(text)
    .page({ current: page, size: 20 })
    .execute();

  return [...shown, ...result.hits];
};
```

Correct:

```tsx
import { useInfiniteQuery } from "@tanstack/react-query";
import {
  flattenHits,
  infiniteQueryOptions,
} from "@priemskiyyy/scout-tanstack-query";
import { scout } from "src/search";

type ProductPagesProps = { text: string };

export const ProductPages = ({ text }: ProductPagesProps) => {
  const query = useInfiniteQuery(
    infiniteQueryOptions(scout.index("products").search(text)),
  );

  const handleMore = () => {
    query.fetchNextPage();
  };

  return (
    <ul>
      {flattenHits(query.data).map((hit) => (
        <li key={hit.id}>{hit.document.name}</li>
      ))}
      <button type="button" onClick={handleMore}>
        More
      </button>
    </ul>
  );
};
```

Incrementing a page number in state and appending each result to an array duplicates hits when the window shifts, loses the list on remount and keeps no cache. Use `infiniteQueryOptions`, `fetchNextPage` and `flattenHits`. Source: docs/recipes.md#de-duplicate-after-flattening.

### HIGH: Building options once in Vue, Solid or Svelte

Wrong:

```ts
import { useQuery } from "@tanstack/vue-query";
import { queryOptions } from "@priemskiyyy/scout-tanstack-query";
import type { Ref } from "vue";
import { scout } from "src/search";

export const useProductSearch = (text: Ref<string>) =>
  useQuery(queryOptions(scout.index("products").search(text.value)));
```

Correct:

```ts
import { useQuery } from "@tanstack/vue-query";
import { queryOptions } from "@priemskiyyy/scout-tanstack-query";
import { computed } from "vue";
import type { Ref } from "vue";
import { scout } from "src/search";

export const useProductSearch = (text: Ref<string>) =>
  useQuery(
    computed(() => queryOptions(scout.index("products").search(text.value))),
  );
```

Options built once capture the first search, so the query never sees later input. The same goes for options computed outside the tracked function in Solid and Svelte: pass a `computed`, an accessor or a getter. Source: references/frameworks.md.

### MEDIUM: Casting a URL value into `.sort()`

`.sort(params.get("sort") as "priceAsc")` compiles, but an unknown value makes `queryOptions` throw `configuration` during render. It calls `search.key()` while building the options. Narrow against the declaration first: `Object.hasOwn(products.sorts, value)` holds for `"relevance"` and every declared sort. Source: src/queryOptions.ts.

### MEDIUM: Memoizing the search to keep the key stable

`useMemo(() => products.search(text), [text])` keeps nothing stable that TanStack Query reads. It finds the entry by hashing the key's contents, and `queryOptions` calls `key()`, which resolves the search into a new array, on every render. Build the search inline from state. Source: src/queryOptions.ts.

### MEDIUM: Flattening in render where the array's identity matters

`flattenHits(query.data)` returns a new array on every render. Mapping it into rows does not care, but an effect that depends on it re-runs every render and a virtualiser keyed on it starts over. There, run it as `select: (data) => flattenHits(data)`: TanStack passes the result through structural sharing and keeps the previous array while the hits are the same objects. Source: src/flattenHits.ts.

## Completion

- No component calls `execute()`: each search reaches TanStack Query through `queryOptions` or `infiniteQueryOptions`. If one does, replace its effect with `useQuery(queryOptions(search))`.
- Search for `queryKey:`: no Scout query key is written by hand, and every custom `queryFn` forwards the signal. If one is, spread `queryOptions(search)` instead.
- Infinite lists render `flattenHits` keyed on `hit.id`. The `QueryClient` sets `staleTime` and `retry` on purpose. If a list keys on position or the `QueryClient` keeps the defaults, change it as the patterns show.
- Change an input, such as the text, a filter, the sort or the page size, then change it back: the earlier results show at once from the cache. If they do not, the key is not derived from the search.

## References

- Read [frameworks](references/frameworks.md) before using Scout with Vue Query, Solid Query or Svelte Query.

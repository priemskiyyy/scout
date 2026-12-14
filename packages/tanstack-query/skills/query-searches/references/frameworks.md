# Vue, Solid and Svelte

`queryOptions` and `infiniteQueryOptions` return plain objects, so every TanStack Query adapter takes them. What differs is how the query learns that the search changed: in each framework the options must be produced inside something the query re-reads, never computed once.

## Vue Query

```ts
// src/useProductSearch.ts
import { useInfiniteQuery, useQuery } from "@tanstack/vue-query";
import {
  flattenHits,
  infiniteQueryOptions,
  queryOptions,
} from "@priemskiyyy/scout-tanstack-query";
import { computed } from "vue";
import type { Ref } from "vue";
import { scout } from "src/search";

export const useProductSearch = (
  text: Ref<string>,
  brand: Ref<string | null>,
) => {
  const search = computed(() => {
    const base = scout.index("products").search(text.value).facets("brand");
    const selected = brand.value;

    return selected === null
      ? base
      : base.where((product) => product.brand.eq(selected));
  });

  const results = useQuery(
    computed(() => ({ ...queryOptions(search.value), staleTime: 30_000 })),
  );

  const list = useInfiniteQuery(() => ({
    ...infiniteQueryOptions(search.value.page({ size: 20 })),
    staleTime: 30_000,
  }));

  const hits = computed(() => flattenHits(list.data.value));

  return { results, list, hits };
};
```

Pass a `computed` or a getter. `useQuery(queryOptions(search.value))` reads `search.value` once during setup and never refetches when `text` changes. Copy a ref's value into a local before using it inside a `where` callback, as `selected` does, so the narrowed type survives.

## Solid Query

```tsx
/** @jsxImportSource solid-js */
import { useInfiniteQuery } from "@tanstack/solid-query";
import {
  flattenHits,
  infiniteQueryOptions,
} from "@priemskiyyy/scout-tanstack-query";
import { For, createMemo } from "solid-js";
import type { Accessor } from "solid-js";
import { scout } from "src/search";

type ProductListProps = { text: Accessor<string> };

export const ProductList = (props: ProductListProps) => {
  const search = createMemo(() =>
    scout.index("products").search(props.text()).page({ size: 20 }),
  );

  const query = useInfiniteQuery(() => ({
    ...infiniteQueryOptions(search()),
    staleTime: 30_000,
  }));

  const hits = createMemo(() => flattenHits(query.data));

  return (
    <ul>
      <For each={hits()}>{(hit) => <li>{hit.document.name}</li>}</For>
    </ul>
  );
};
```

Solid Query takes an accessor and tracks the signals read inside it, so the search must be read there (`search()`), not before. The pragma on the first line is only for this standalone example; a Solid project sets `"jsxImportSource": "solid-js"` in its tsconfig. In Solid, `query.data` is read directly, not through `.value`.

## Svelte Query

```ts
// src/products.svelte.ts
import { createQuery } from "@tanstack/svelte-query";
import { queryOptions } from "@priemskiyyy/scout-tanstack-query";
import { scout } from "src/search";

export const createProductQuery = (getText: () => string) =>
  createQuery(() => ({
    ...queryOptions(scout.index("products").search(getText()).facets("brand")),
    staleTime: 30_000,
  }));
```

Svelte Query 6 takes a function and re-runs it when the runes it reads change. Pass a getter for the input (`() => text` from a component's `$state`) rather than the string itself, which would be captured once. In a component, a `$derived` search read inside the function works the same way.

## Common to all three

- Build the search inside the reactive function, a `computed` or a memo, never in an `onMounted` or effect that writes results somewhere.
- `flattenHits` returns a new array each call: keep it in `computed`, `createMemo` or `$derived` over the query's data.
- A `Scout` replaced on sign-out must be read reactively too: keep it in a `shallowRef`, a signal or `$state.raw`, and read it inside the same reactive function, so queries switch to the new instance instead of searching the disposed one.

---
name: test-searches
description: "Use when writing tests for application code that searches
  with @priemskiyyy/scout, without a search engine: checking the request a
  filter built from UI state sends, answering with fixture documents,
  controlling the order answers arrive in, testing cancellation and stale
  answers, simulating an engine failure or refusal, counting disposals, or
  testing TanStack Query options. Uses createMockSearchAdapter from
  @priemskiyyy/scout/mock. Not for testing an adapter against the conformance
  suite (write-adapter)."
metadata:
  purpose: "Teach how to test code that builds and runs Scout searches against the mock adapter, so tests assert the request the core resolved and the result it mapped instead of mocking Scout itself."
  type: core
  library: "@priemskiyyy/scout"
  library_version: "0.1.2"
sources:
  - src/mock/createMockSearchAdapter.ts
  - src/mock/types/MockSearchAdapterOptions.ts
  - src/mock/types/MockSearchRequest.ts
  - src/utils/internal/executeSearch.ts
  - priemskiyyy/scout:docs/writing-an-adapter.md
  - priemskiyyy/scout:docs/installation.md
requires:
  - build-searches
---

# Testing code that searches

Read build-searches first: these tests exercise the builders and results it describes.

`createMockSearchAdapter` from `@priemskiyyy/scout/mock` is an adapter for tests. Bound to the application's own index declaration in a real `Scout`, it records every request after the core resolved it, answers with what the test says, and can hold, fail, refuse or ignore cancellation on purpose. Everything else stays real:

- filter normalisation;
- query identity;
- document validation;
- facet decoding;
- page derivation.

## Rules

- Bind the mock adapter to the real index declaration in a real `Scout`, and never mock Scout itself (see Setup).
- Assert the resolved request's fields, the mapped result or the error code, never only that a search ran (see Common Mistakes).
- Check fixture documents against the schema's type with `satisfies` (see Answer with documents that pass the schema).
- Pass `hold: true` whenever the test controls when answers arrive (see Hold answers to test cancellation and ordering).
- Create the `Scout` and the mock in each test, and dispose the `Scout` at the end (see Setup).

## Setup

```ts
// src/searchProducts.ts
import type {
  IndexShapeOf,
  SearchAdapter,
  SearchIndex,
} from "@priemskiyyy/scout";
import type { products } from "src/products";

export type ProductIndex = SearchIndex<
  IndexShapeOf<typeof products, SearchAdapter>
>;

export const searchProducts = (
  index: ProductIndex,
  text: string,
  maxPrice: number | null,
) => {
  let search = index.search(text).facets("brand").page({ size: 20 });

  if (maxPrice !== null) {
    search = search.where((product) => product.price.lte(maxPrice));
  }

  return search;
};
```

```ts
// src/searchProducts.test.ts
import { Scout } from "@priemskiyyy/scout";
import { createMockSearchAdapter } from "@priemskiyyy/scout/mock";
import { expect, test } from "vitest";
import { products } from "src/products";
import { searchProducts } from "src/searchProducts";

test("a price cap reaches the engine as a range", async () => {
  const mock = createMockSearchAdapter();
  const scout = new Scout({
    indexes: { products },
    adapters: { products: mock.adapter },
  });

  await searchProducts(scout.index("products"), "boots", 100).execute();

  expect(mock.requests[0]?.request).toMatchObject({
    query: "boots",
    facets: ["brand"],
    page: { current: 1, size: 20 },
    filter: { type: "comparison", field: "price", operator: "lte", value: 100 },
  });

  scout.dispose();
});
```

- Code under test takes an index handle typed with `SearchAdapter`. Production passes `scout.index("products")` from the Typesense-backed instance and the test passes the mock-backed one, over the same declaration.
- Keep the declaration in its own module, so a test imports it without building the production client.

| Option                                 | Effect                                                                                      |
| -------------------------------------- | ------------------------------------------------------------------------------------------- |
| `response`                             | A function from the request to the answer, used when not holding; throwing refuses or fails |
| `hold`                                 | Every answer waits until the test calls `settle` or `fail` on the recorded request          |
| `ignoreSignal`                         | The mock keeps running after an abort, like an SDK with no cancellation                     |
| `fingerprint`                          | What `fingerprint()` returns, `"mock"` by default; it joins every `key()`                   |
| `sorts`, `profiles`, `reservedOptions` | The adapter configuration that the `Scout` constructor and search resolution check          |

Without `response` or `hold`, every search answers with no hits and an exact total of 0. Each entry of `mock.requests` is one search, with:

- `request`, the resolved request the engine would receive;
- `aborted()`, whether its signal fired;
- `settle(response)` and `fail(reason)`, which answer a held request.

`mock.disposals()` counts `dispose` calls.

## Core Patterns

### Answer with documents that pass the schema

Use this when a test checks how results, facets and pages are mapped.

```ts
import { Scout } from "@priemskiyyy/scout";
import { createMockSearchAdapter } from "@priemskiyyy/scout/mock";
import { expect, test } from "vitest";
import { products } from "src/products";
import type { Product } from "src/products";

const boots = {
  id: "p1",
  name: "Trail boots",
  brand: "Nimbus",
  price: 120,
  inStock: true,
  tags: ["waterproof"],
} satisfies Product;

test("results map documents, facets and the page", async () => {
  const mock = createMockSearchAdapter({
    response: () => ({
      hits: [{ document: boots, highlights: {}, native: null }],
      total: { value: 41, accuracy: "exact", scope: "matches" },
      facets: {
        brand: {
          values: [{ value: "Nimbus", count: 41 }],
          exhaustive: true,
          native: null,
        },
      },
      took: 3,
      native: null,
    }),
  });

  const scout = new Scout({
    indexes: { products },
    adapters: { products: mock.adapter },
  });

  const result = await scout
    .index("products")
    .search("boots")
    .facets("brand")
    .page({ size: 1 })
    .execute();

  expect(result.hits.map((hit) => hit.id)).toEqual(["p1"]);
  expect(result.facets.brand.values).toEqual([{ value: "Nimbus", count: 41 }]);
  expect(result.page).toEqual({ current: 1, size: 1, next: 2, previous: null });
  expect(result.took).toEqual({ milliseconds: 3, source: "provider" });

  scout.dispose();
});
```

- Documents pass through the index schema, so an invalid fixture fails the search with `validation` exactly as production would. Check fixtures against the schema's type with `satisfies`.
- The core derives the page from the total, the page size and the hit count, so assert it rather than setting it.

### Hold answers to test cancellation and ordering

Use this when a test covers aborts, stale answers or answers that arrive out of order.

```ts
import { Scout } from "@priemskiyyy/scout";
import { createMockSearchAdapter } from "@priemskiyyy/scout/mock";
import { expect, test } from "vitest";
import { products } from "src/products";

test("an aborted search rejects even if its answer arrives later", async () => {
  const mock = createMockSearchAdapter({ hold: true, ignoreSignal: true });
  const scout = new Scout({
    indexes: { products },
    adapters: { products: mock.adapter },
  });

  const controller = new AbortController();
  const first = scout
    .index("products")
    .search("bo")
    .execute({ signal: controller.signal });
  const second = scout.index("products").search("boots").execute();

  controller.abort();

  mock.requests[1]?.settle({
    hits: [],
    total: { value: 0, accuracy: "exact", scope: "matches" },
    facets: {},
    took: null,
    native: null,
  });

  mock.requests[0]?.settle({
    hits: [],
    total: { value: 0, accuracy: "exact", scope: "matches" },
    facets: {},
    took: null,
    native: null,
  });

  await expect(first).rejects.toMatchObject({ code: "aborted" });
  await expect(second).resolves.toMatchObject({ hits: [] });
  expect(mock.requests[0]?.aborted()).toBe(true);

  scout.dispose();
});
```

- The adapter is called synchronously inside `execute()`, so `mock.requests` holds the request as soon as `execute()` returns.
- With `hold`, the test settles requests in any order.
- `ignoreSignal` models an SDK that cannot cancel: the core still rejects the caller at once and refuses the late answer.

### Fail and refuse on purpose

Use this when a test covers an error state or a screen's fallback for a refused feature.

```ts
import { Scout, ScoutError } from "@priemskiyyy/scout";
import { createMockSearchAdapter } from "@priemskiyyy/scout/mock";
import { expect, test } from "vitest";
import { products } from "src/products";

test("an engine failure is a provider error with the cause kept", async () => {
  const mock = createMockSearchAdapter({ hold: true });
  const scout = new Scout({
    indexes: { products },
    adapters: { products: mock.adapter },
  });

  const pending = scout.index("products").search("boots").execute();
  const outage = new Error("Search is down");

  mock.requests[0]?.fail(outage);

  await expect(pending).rejects.toMatchObject({
    code: "provider",
    cause: outage,
  });

  scout.dispose();
});

test("a refusal reaches the caller unchanged", async () => {
  const mock = createMockSearchAdapter({
    response: () => {
      throw new ScoutError({
        code: "unsupported-feature",
        message: "This engine has no facets.",
      });
    },
  });

  const scout = new Scout({
    indexes: { products },
    adapters: { products: mock.adapter },
  });

  await expect(
    scout.index("products").search("boots").facets("brand").execute(),
  ).rejects.toMatchObject({ code: "unsupported-feature" });

  scout.dispose();
  expect(mock.disposals()).toBe(1);
});
```

- Anything that is not a `ScoutError` becomes `provider`, with the original on `cause`.
- A `ScoutError` passes through unchanged, which is how a test drives the screen's `unsupported-feature` fallback.

### Test TanStack Query options without a component

Use this when a test checks query identity or cache sharing.

```ts
import { Scout } from "@priemskiyyy/scout";
import { createMockSearchAdapter } from "@priemskiyyy/scout/mock";
import { queryOptions } from "@priemskiyyy/scout-tanstack-query";
import { QueryClient } from "@tanstack/query-core";
import { expect, test } from "vitest";
import { products } from "src/products";

test("two equivalent searches share one cache entry", async () => {
  const mock = createMockSearchAdapter();
  const scout = new Scout({
    indexes: { products },
    adapters: { products: mock.adapter },
  });
  const queryClient = new QueryClient();
  const index = scout.index("products");

  await queryClient.fetchQuery(
    queryOptions(index.search("boots").facets("brand", "tags")),
  );
  await queryClient.fetchQuery(
    queryOptions(index.search("boots").facets("tags").facets("brand")),
  );

  expect(queryClient.getQueryCache().getAll()).toHaveLength(1);

  queryClient.clear();
  scout.dispose();
});
```

- The query key is `search.key()`, which already includes the mock's fingerprint, so a test asserts cache sharing by counting cache entries.
- Counting `mock.requests` instead also counts refetches: with the default `staleTime` of 0, the second `fetchQuery` fetches again into the same entry.

## Common Mistakes

### HIGH: Mocking Scout instead of binding the mock adapter

Wrong:

```ts
import { expect, test, vi } from "vitest";
import { searchProducts } from "src/searchProducts";
import type { ProductIndex } from "src/searchProducts";

test("a price cap filters the search", () => {
  const where = vi.fn();
  const page = () => ({ where });
  const fakeIndex = { search: () => ({ facets: () => ({ page }) }) };

  searchProducts(fakeIndex as unknown as ProductIndex, "boots", 100);

  expect(where).toHaveBeenCalled();
});
```

Correct:

```ts
import { Scout } from "@priemskiyyy/scout";
import { createMockSearchAdapter } from "@priemskiyyy/scout/mock";
import { expect, test } from "vitest";
import { products } from "src/products";
import { searchProducts } from "src/searchProducts";

test("a price cap reaches the engine as a range", async () => {
  const mock = createMockSearchAdapter();
  const scout = new Scout({
    indexes: { products },
    adapters: { products: mock.adapter },
  });

  await searchProducts(scout.index("products"), "boots", 100).execute();

  expect(mock.requests[0]?.request.filter).toEqual({
    type: "comparison",
    field: "price",
    operator: "lte",
    value: 100,
  });

  scout.dispose();
});
```

A `vi.mock("src/search")` or a hand-rolled fake builder skips filter normalisation, identity, validation and page derivation, so tests pass while production searches send something else. Bind `createMockSearchAdapter().adapter` to the real declaration in a real `Scout`. Source: src/mock/createMockSearchAdapter.ts.

### HIGH: Asserting that a search ran instead of what it asked

Wrong:

```ts
import { Scout } from "@priemskiyyy/scout";
import { createMockSearchAdapter } from "@priemskiyyy/scout/mock";
import { expect, test } from "vitest";
import { products } from "src/products";
import { searchProducts } from "src/searchProducts";

test("a price cap searches", async () => {
  const mock = createMockSearchAdapter();
  const scout = new Scout({
    indexes: { products },
    adapters: { products: mock.adapter },
  });

  await searchProducts(scout.index("products"), "boots", 100).execute();

  expect(mock.requests).toHaveLength(1);

  scout.dispose();
});
```

Correct:

```ts
import { Scout } from "@priemskiyyy/scout";
import { createMockSearchAdapter } from "@priemskiyyy/scout/mock";
import { expect, test } from "vitest";
import { products } from "src/products";
import { searchProducts } from "src/searchProducts";

test("a price cap reaches the engine as a range", async () => {
  const mock = createMockSearchAdapter();
  const scout = new Scout({
    indexes: { products },
    adapters: { products: mock.adapter },
  });

  await searchProducts(scout.index("products"), "boots", 100).execute();

  expect(mock.requests[0]?.request).toMatchObject({
    query: "boots",
    facets: ["brand"],
    filter: { field: "price", operator: "lte", value: 100 },
  });

  scout.dispose();
});
```

A request count alone proves nothing about the filter, sort, facets or page. Assert `mock.requests[n]?.request` with the values the UI state should produce. The request is the resolved one, with the sort as `{ name, by }`, the profile's `searchable` fields and the normalised filter. Source: src/types/AdapterSearchRequest.ts.

### HIGH: Fixture documents that fail the schema

Wrong:

```ts
export const boots = {
  id: "p1",
  name: "Trail boots",
  price: 120,
};
```

Correct:

```ts
import type { Product } from "src/products";

export const boots = {
  id: "p1",
  name: "Trail boots",
  brand: "Nimbus",
  price: 120,
  inStock: true,
  tags: ["waterproof"],
} satisfies Product;
```

A response document missing a schema field rejects the whole search with `validation`, or is dropped and counted on `skipped` under `validate: "skip"`. Check fixtures against the schema's output type with `satisfies`, so the compiler finds the missing field first. Source: src/utils/internal/mapSearchResponse.ts.

### MEDIUM: Expecting the mock to evaluate filters

The mock answers with `response(request)` or an empty result, and never matches documents against the query or filter. When a test needs real matching, bind an in-process engine such as Fuse.js, MiniSearch or Orama to the same declaration instead. Source: src/mock/createMockSearchAdapter.ts.

### MEDIUM: Settling a request that is not held

Without `hold: true`, the mock answers at once, so a later `settle` or `fail` changes nothing. Pass `hold: true` whenever the test controls timing. Source: src/mock/createMockSearchAdapter.ts.

### MEDIUM: Sharing one instance across tests

A `Scout` or mock shared between tests carries recorded requests and held answers into the next test. Create both per test and dispose the `Scout` at the end. Source: src/mock/createMockSearchAdapter.ts.

## Completion

- Each test builds its own `Scout` over the real declaration with a fresh mock, and disposes it. If a `Scout` or a mock lives at module level, move it into the test.
- Assertions name the resolved request's fields, the mapped result or the `ScoutError` code. If a test only checks that something was called, assert `mock.requests[n]?.request` instead.
- Search the tests for `vi.mock` of a module that exports a `Scout`: there are none. If there is one, bind the mock adapter instead.
- Break the filter or drop the signal once, and watch each new test fail before trusting it. If it still passes, it asserts too little.

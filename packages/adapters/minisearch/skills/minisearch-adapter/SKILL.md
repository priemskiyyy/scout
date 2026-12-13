---
name: minisearch-adapter
description: "Use when binding a Scout index to an in-process MiniSearch
  instance (@priemskiyyy/scout-minisearch): minisearch({ index, wildcard,
  revision, resolve, profiles }), MiniSearch.wildcard for empty-query
  browsing, storeFields or resolve so results pass the schema and filters
  can read fields, a corpus revision bumped after add, discard, replace or
  removeAll, prefix, fuzzy, boost and combineWith profiles, provider options
  that must stay plain data, and refused facets and highlights."
metadata:
  purpose: "Teach how to serve a Scout index from a MiniSearch instance in the same process: what a result must carry to become a valid document, how browsing works, and how the revision keeps cached results in step with a corpus Scout cannot watch."
  type: sub-skill
  library: "@priemskiyyy/scout-minisearch"
  library_version: "0.1.0"
sources:
  - src/minisearch.ts
  - src/types/MiniSearchOptions.ts
  - src/types/MiniSearchProfile.ts
  - src/utils/getResultsFromIndex.ts
  - src/utils/getSearchOptions.ts
  - src/utils/getDocumentFromResult.ts
  - src/utils/constants/parameters.ts
  - priemskiyyy/scout:docs/adapters.md
requires:
  - "@priemskiyyy/scout#declare-indexes"
---

# MiniSearch adapter

Read `@priemskiyyy/scout#declare-indexes` first: the index says what a search can do, and this adapter only says how MiniSearch does it.

MiniSearch answers every match at once and synchronously, so the adapter filters with MiniSearch's own `filter` predicate, sorts all matches and then cuts the page: totals are exact and page two is the real page two. It has no facet index and no match positions, so facets and highlights are refused.

## Setup

```ts
// src/catalogue.ts
import { Scout } from "@priemskiyyy/scout";
import { minisearch } from "@priemskiyyy/scout-minisearch";
import MiniSearch from "minisearch";
import { products } from "src/products";
import type { Product } from "src/products";

const catalogue = new MiniSearch<Product>({
  fields: ["name", "brand"],
  storeFields: ["name", "brand", "price", "inStock", "tags"],
});

let revision = 0;

export const addProducts = (items: readonly Product[]) => {
  catalogue.addAll(items);
  revision += 1;
};

export const discardProduct = (id: string) => {
  catalogue.discard(id);
  revision += 1;
};

export const scout = new Scout({
  indexes: { products },
  adapters: {
    products: minisearch({
      index: catalogue,
      wildcard: MiniSearch.wildcard,
      revision: () => revision,
      profiles: {
        autocomplete: { prefix: true, fuzzy: 0.2 },
        default: { fuzzy: 0.1, combineWith: "AND" },
      },
    }),
  },
});
```

`minisearch` 7 is a peer dependency and the instance is yours; the adapter only calls `search` on it. `wildcard` is `MiniSearch.wildcard` (minisearch 7.2): without it an empty query is refused with `unsupported-feature`, since the adapter imports no SDK and cannot name the symbol itself. `revision` is read whenever a query key is built and becomes the fingerprint `minisearch:<revision>`; a search always runs against the instance as it is now. `profiles` is keyed by the index's profile names and takes `prefix`, `fuzzy`, `maxFuzzy`, `boost`, `weights`, `combineWith` and `bm25`; the fields a profile searches come from the index.

## Core Patterns

### Store every field the schema needs, or resolve the document

A MiniSearch result carries its id, score, match report and only the fields in `storeFields`. Without `resolve`, the document is those stored fields plus MiniSearch's `id`, validated against the index schema, so `storeFields` lists every schema field except `id`. Filters and sorts read the same document, so a filterable or sorted field must be stored too. An instance that stores nothing is refused with `configuration`, naming `storeFields` and `resolve`.

### Resolve from your own store when storing everything is too much

```ts
import { Scout } from "@priemskiyyy/scout";
import { minisearch } from "@priemskiyyy/scout-minisearch";
import MiniSearch from "minisearch";
import { products } from "src/products";
import type { Product } from "src/products";

const byId = new Map<string, Product>();

const catalogue = new MiniSearch<Product>({ fields: ["name", "brand"] });

let revision = 0;

export const loadProducts = (items: readonly Product[]) => {
  for (const item of items) {
    byId.set(item.id, item);
  }

  catalogue.addAll(items);
  revision += 1;
};

export const scout = new Scout({
  indexes: { products },
  adapters: {
    products: minisearch({
      index: catalogue,
      wildcard: MiniSearch.wildcard,
      revision: () => revision,
      resolve: (id) => (typeof id === "string" ? byId.get(id) : undefined),
    }),
  },
});
```

`resolve(id, stored)` runs for every match a filtered or sorted search considers, not only for the page, so keep it a synchronous lookup. A hit it cannot resolve fails schema validation when it reaches the page, so the map and the index change together.

### Tune with plain provider options

```ts
import { scout } from "src/catalogue";

const search = scout
  .index("products")
  .search("trail shoe")
  .provider({ fuzzy: 0.3, combineWith: "OR" });
```

`.provider()` takes the same tuning as a profile, merged over it. `fields` and `filter` are written by the adapter, so a JavaScript caller that sets either is refused with `configuration`. Provider options join the query key, so they must be plain data: a function-valued `prefix` or `fuzzy` is refused with `configuration`. Put function-valued tuning in a profile, which is adapter configuration and never part of a key.

### Bump the revision with every write

Scout does not watch the instance. Bump the revision in the same function that calls `add`, `addAll`, `discard`, `replace`, `remove` or `removeAll`, or that loads a serialised index, so no write path can forget it. A mounted query keeps its key until its component renders again, so also invalidate `["scout"]` after a write when the screen must refresh at once.

## Common Mistakes

### HIGH: Results missing schema fields

`new MiniSearch({ fields: ["name"] })` with no `storeFields` answers ids and scores only, and the search is refused with `configuration`; storing some fields fails `validation` on the missing ones. List every schema field in `storeFields`, or pass `resolve`. Source: src/utils/getDocumentFromResult.ts.

### HIGH: Browsing without the wildcard

An empty search box, `enabled` left on, and an adapter built without `wildcard: MiniSearch.wildcard` make the first render reject with `unsupported-feature`. Pass the wildcard (minisearch 7.2 or later). Source: src/utils/getResultsFromIndex.ts.

### HIGH: A revision that never changes

`revision: () => 1`, or a copy taken at creation, freezes every query key, so cached searches keep answering from the old corpus until they go stale or are invalidated: added documents stay missing and discarded ones keep rendering. Read the live counter inside the function and bump it in every write path. Source: src/minisearch.ts.

### MEDIUM: Functions in provider options

`.provider({ prefix: (term) => term.length > 3 })` compiles against `MiniSearchProfile` and is refused with `configuration` when the key is built, because functions cannot be part of query identity. Move it to a named profile. Source: src/types/MiniSearchProfile.ts.

### MEDIUM: Asking for facets or highlights

Both are refused with `unsupported-feature` before the index is searched. Counting facets would mean tallying every match per search, and MiniSearch reports which field matched but not where. Use Orama for facets or Fuse.js with `includeMatches` for highlights on an in-process index. Source: src/minisearch.ts.

## Completion

- `wildcard: MiniSearch.wildcard` is passed whenever an empty query can reach the index.
- Every schema field is stored or produced by `resolve`, including every filterable and sorted field.
- Every write path bumps the revision; provider options hold only plain values.

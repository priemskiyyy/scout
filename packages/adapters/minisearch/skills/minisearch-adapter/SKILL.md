---
name: minisearch-adapter
description: "Use when serving a Scout index from a MiniSearch instance in the
  same process with @priemskiyyy/scout-minisearch: storing or resolving the
  fields each result needs, browsing with an empty search box, tuning prefix,
  fuzzy and boost per profile or per search, keeping cached results current
  after adding or discarding documents, or fixing searches refused for missing
  fields, the wildcard, functions in provider options, facets or highlights.
  Not for declaring the index (declare-indexes)."
metadata:
  purpose: "Teach how to serve a Scout index from a MiniSearch instance in the same process: what a result must carry to become a valid document, how browsing works, and how the revision keeps cached results in step with a corpus Scout cannot watch."
  type: sub-skill
  library: "@priemskiyyy/scout-minisearch"
  library_version: "0.1.1"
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

## Rules

- Pass `wildcard: MiniSearch.wildcard` whenever an empty search box can reach the index (see Setup).
- Store every schema field in `storeFields`, or resolve the document from your own store (see Store every field the schema needs, or resolve the document).
- Keep provider options plain data, and put function-valued tuning in a profile (see Tune with plain provider options).
- Bump the revision in every function that writes to the instance (see Bump the revision with every write).
- Serve facets from Orama and highlights from Fuse.js, because this adapter refuses both (see Common Mistakes).

MiniSearch answers every match at once and synchronously. The adapter filters them with MiniSearch's own `filter` predicate, sorts all of them, and then cuts the page, so totals are exact and page two is the real page two. MiniSearch has no facet index and no match positions, so facets and highlights are refused.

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

export const addProducts = (items: Product[]) => {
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

- `minisearch` 7 is a peer dependency. The instance is yours, and the adapter only calls `search` on it.
- `wildcard` is `MiniSearch.wildcard`, from minisearch 7.2. Without it an empty query is refused with `unsupported-feature`, because the adapter imports no SDK and cannot name the symbol itself.
- `revision` is read whenever a query key is built, and becomes the fingerprint `minisearch:<revision>`.
- `profiles` is keyed by the index's profile names, and the fields a profile searches come from the index. Each profile takes these MiniSearch options:
  - `prefix`, `fuzzy` and `maxFuzzy`
  - `boost` and `weights`
  - `combineWith`
  - `bm25`

## Core Patterns

### Store every field the schema needs, or resolve the document

Use this when deciding what a MiniSearch result carries, and resolve from your own store when storing every field is too much.

```ts
import { Scout } from "@priemskiyyy/scout";
import { minisearch } from "@priemskiyyy/scout-minisearch";
import MiniSearch from "minisearch";
import { products } from "src/products";
import type { Product } from "src/products";

const byId = new Map<string, Product>();

const catalogue = new MiniSearch<Product>({ fields: ["name", "brand"] });

let revision = 0;

export const loadProducts = (items: Product[]) => {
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

- A result carries its id, score, match report and only the fields in `storeFields`. Without `resolve`, the document is those fields plus MiniSearch's `id`, validated against the index schema. So `storeFields` lists every schema field except `id`, as in Setup.
- Filters and sorts read the same document, so a filterable or sorted field must be stored too. An instance that stores nothing is refused with `configuration`, naming `storeFields` and `resolve`.
- `resolve(id, stored)` runs for every match a filtered or sorted search considers, not only for the page, so keep it a synchronous lookup.
- A hit `resolve` cannot find fails schema validation when it reaches the page, so change the map and the index together.

### Tune with plain provider options

Use this when one screen needs different matching than its profile gives, such as looser fuzziness.

```ts
import { scout } from "src/catalogue";

const search = scout
  .index("products")
  .search("trail shoe")
  .provider({ fuzzy: 0.3, combineWith: "OR" });
```

- `.provider()` takes the same tuning as a profile, merged over it.
- `fields` and `filter` are written by the adapter, so a JavaScript caller that sets either is refused with `configuration`.
- Provider options join the query key, so they must be plain data. A function-valued `prefix` or `fuzzy` is refused with `configuration`.
- Put function-valued tuning in a profile, which is adapter configuration and never part of a key.

### Bump the revision with every write

Use this when anything adds, discards, replaces or reloads documents.

```ts
import type { QueryClient } from "@tanstack/react-query";
import { discardProduct } from "src/catalogue";

export const removeFromCatalogue = async (
  queryClient: QueryClient,
  id: string,
) => {
  discardProduct(id);
  await queryClient.invalidateQueries({ queryKey: ["scout"] });
};
```

- Scout does not watch the instance. Bump the revision in the same function that calls `add`, `addAll` or `discard`, so no write path can forget it.
- The same goes for `replace`, `remove`, `removeAll` and loading a serialised index.
- A search always runs against the instance as it is now. The revision only decides which query key, and so which cache entry, it belongs to.
- A mounted query keeps its key until its component renders again, so invalidate `["scout"]` after a write when the screen must refresh at once.

## Common Mistakes

### HIGH: Results missing schema fields

Wrong:

```ts
import MiniSearch from "minisearch";
import type { Product } from "src/products";

export const catalogue = new MiniSearch<Product>({ fields: ["name", "brand"] });
```

Correct:

```ts
import MiniSearch from "minisearch";
import type { Product } from "src/products";

export const catalogue = new MiniSearch<Product>({
  fields: ["name", "brand"],
  storeFields: ["name", "brand", "price", "inStock", "tags"],
});
```

Without `storeFields`, MiniSearch answers ids and scores only, and the search is refused with `configuration`. Storing only some fields fails `validation` on the missing ones, so list every schema field, or pass `resolve`. Source: src/utils/getDocumentFromResult.ts.

### HIGH: Browsing without the wildcard

Wrong:

```ts
import { minisearch } from "@priemskiyyy/scout-minisearch";
import type MiniSearch from "minisearch";
import type { Product } from "src/products";

export const createAdapter = (
  catalogue: MiniSearch<Product>,
  getRevision: () => number,
) => minisearch({ index: catalogue, revision: getRevision });
```

Correct:

```ts
import { minisearch } from "@priemskiyyy/scout-minisearch";
import MiniSearch from "minisearch";
import type { Product } from "src/products";

export const createAdapter = (
  catalogue: MiniSearch<Product>,
  getRevision: () => number,
) =>
  minisearch({
    index: catalogue,
    wildcard: MiniSearch.wildcard,
    revision: getRevision,
  });
```

With an empty search box and `enabled` left on, the first render rejects with `unsupported-feature`. Pass the wildcard, which needs minisearch 7.2 or later. Source: src/utils/getResultsFromIndex.ts.

### HIGH: A revision that never changes

Wrong:

```ts
import { minisearch } from "@priemskiyyy/scout-minisearch";
import MiniSearch from "minisearch";
import type { Product } from "src/products";

const catalogue = new MiniSearch<Product>({
  fields: ["name", "brand"],
  storeFields: ["name", "brand", "price", "inStock", "tags"],
});

export const adapter = minisearch({
  index: catalogue,
  wildcard: MiniSearch.wildcard,
  revision: () => 1,
});
```

Correct:

```ts
import { minisearch } from "@priemskiyyy/scout-minisearch";
import MiniSearch from "minisearch";
import type { Product } from "src/products";

const catalogue = new MiniSearch<Product>({
  fields: ["name", "brand"],
  storeFields: ["name", "brand", "price", "inStock", "tags"],
});

let revision = 0;

export const addProducts = (items: Product[]) => {
  catalogue.addAll(items);
  revision += 1;
};

export const adapter = minisearch({
  index: catalogue,
  wildcard: MiniSearch.wildcard,
  revision: () => revision,
});
```

A constant, or a copy taken at creation, freezes every query key, so cached searches answer from the old corpus until they go stale or are invalidated: added documents stay missing and discarded ones keep rendering. Read the live counter inside the function, and bump it in every write path. Source: src/minisearch.ts.

### MEDIUM: Functions in provider options

`.provider({ prefix: (term) => term.length > 3 })` compiles against `MiniSearchProfile`. It is refused with `configuration` when the key is built, because functions cannot be part of query identity. Move it to a named profile. Source: src/types/MiniSearchProfile.ts.

### MEDIUM: Asking for facets or highlights

Both are refused with `unsupported-feature` before the index is searched. Counting facets would mean tallying every match on each search, and MiniSearch reports which field matched but not where. Use Orama for facets, or Fuse.js with `includeMatches` for highlights on an in-process index. Source: src/minisearch.ts.

## Completion

- An empty search box renders documents. If it shows an `unsupported-feature` error, pass `wildcard: MiniSearch.wildcard`, which needs minisearch 7.2 or later.
- A search that filters and sorts by every declared field returns hits. If it is refused with `configuration` or rejects with `validation`, the message names a missing field. Store it in `storeFields`, or produce it in `resolve`.
- The same search's `key()` differs before and after each write to the instance. If it does not, bump the revision in the function that writes.
- Every `.provider()` call passes only plain values. If one is refused with `configuration`, move function-valued tuning into a named profile, and set fields and filters through the index declaration and `.where()`.

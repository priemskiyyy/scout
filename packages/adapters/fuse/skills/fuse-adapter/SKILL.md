---
name: fuse-adapter
description: "Use when serving a Scout index from a Fuse.js instance in the
  same process with @priemskiyyy/scout-fuse: building the instance so every
  searched field and highlight works, narrowing a search with a profile,
  browsing with an empty box, keeping cached results current after adding,
  removing or replacing documents, or fixing searches refused for a missing
  key, highlights, facets or provider options. Not for declaring the index
  (declare-indexes) or counting facets in process (orama-adapter)."
metadata:
  purpose: "Teach how to serve a Scout index from a Fuse.js instance: what the instance must be built with for each declared capability, and how the revision keeps cached results in step with a collection Scout cannot watch."
  type: sub-skill
  library: "@priemskiyyy/scout-fuse"
  library_version: "0.1.0"
sources:
  - src/fuse.ts
  - src/types/FuseAdapterOptions.ts
  - src/types/FuseIndex.ts
  - src/utils/getQueryFromRequest.ts
  - src/utils/getSortedHits.ts
  - src/utils/getHighlightsFromHit.ts
  - priemskiyyy/scout:docs/adapters.md
requires:
  - "@priemskiyyy/scout#declare-indexes"
---

# Fuse.js adapter

Read `@priemskiyyy/scout#declare-indexes` first: the index says what a search can do, and this adapter only says how Fuse.js does it.

## Rules

- Make every field the index and its profiles search a Fuse key (see Build the instance for what the declaration asks).
- Build the instance with `includeMatches: true` wherever the index declares highlights (see Build the instance for what the declaration asks).
- Configure matching on the instance, because this adapter takes no provider options and counts no facets (see Build the instance for what the declaration asks).
- Leave extended and token search off while a profile searches fewer keys than the instance has (see Narrow a search with a profile).
- Bump the revision in every function that writes to the collection, and invalidate a screen that must refresh at once (see Bump the revision with every write).

Fuse returns every match. The adapter filters them with Scout's portable filter, sorts all of them, and then cuts the page, so totals are exact.

## Setup

```ts
// src/catalogue.ts
import { Scout } from "@priemskiyyy/scout";
import { fuse } from "@priemskiyyy/scout-fuse";
import Fuse from "fuse.js";
import { products } from "src/products";
import type { Product } from "src/products";

const engine = new Fuse<Product>([], {
  keys: ["name", "brand"],
  threshold: 0.3,
  includeMatches: true,
  includeScore: true,
});

let revision = 0;

export const replaceCatalogue = (items: Product[]) => {
  engine.setCollection(items);
  revision += 1;
};

export const addProduct = (item: Product) => {
  engine.add(item);
  revision += 1;
};

export const scout = new Scout({
  indexes: { products },
  adapters: {
    products: fuse({ index: engine, revision: () => revision }),
  },
});
```

- `fuse.js` 7 is a peer dependency. The instance is yours, and disposing the `Scout` leaves it usable.
- `revision` is read whenever a query key is built, and becomes the fingerprint `fuse:<revision>`.

## Core Patterns

### Build the instance for what the declaration asks

Use this when creating the Fuse instance for an index, or when a search is refused for a missing key or highlight.

```ts
import Fuse from "fuse.js";
import type { Product } from "src/products";

export const createEngine = (items: Product[]) =>
  new Fuse<Product>(items, {
    keys: [{ name: "name", weight: 2 }, "brand"],
    threshold: 0.3,
    ignoreLocation: true,
    includeMatches: true,
  });
```

- Every `searchable` field, and every field a profile searches, must be a Fuse key. A missing key is refused with `configuration` when a search uses it, and keys are fixed at construction.
- Highlights need `includeMatches: true`. Without it, `.highlight()` is refused with `unsupported-feature` rather than inventing ranges. Match ranges become `{ text, matched }` parts, and an array field keeps the element index in the fragment's `path`.
- Tune matching here, with `threshold`, `ignoreLocation` and key weights. Fuse's only per-search option is a result limit and Scout owns the pages, so the provider options type is `never` and `.provider()` takes nothing.
- Fuse has no facet index, so facets are refused with `unsupported-feature`. Use Orama (orama-adapter) when a screen needs facet counts.

### Narrow a search with a profile

Use this when a screen searches fewer fields than the index, such as an autocomplete over names.

```ts
import { scout } from "src/catalogue";

const suggestions = await scout
  .index("products")
  .search("trail")
  .profile("autocomplete")
  .execute();
```

- A profile that searches every key runs Fuse's own search.
- A profile over fewer keys becomes the logical query `{ $or: [{ name: query }] }`.
- With `useExtendedSearch` or `useTokenSearch` on, that narrower profile is refused with `unsupported-feature` for any query that is not blank.

### Browse and sort over every match

Use this when a screen lists documents before anything is typed, or offers a declared sort.

```ts
import { scout } from "src/catalogue";

const inStock = await scout
  .index("products")
  .search("")
  .where((product) => product.inStock.eq(true))
  .sort("priceAsc")
  .execute();
```

- An empty or blank query is Fuse's own browse: every document in collection order, then the filter and the sort. No extra option is needed, unlike MiniSearch.
- `relevance` keeps Fuse's score order, which is collection order when the instance sets `shouldSort: false`.
- A declared sort compares numbers numerically and strings by code unit. It puts a missing field last in either direction, and keeps Fuse's order on ties.

### Bump the revision with every write

Use this when anything adds, removes or replaces documents, or changes the Fuse options.

```ts
import type { QueryClient } from "@tanstack/react-query";
import { replaceCatalogue } from "src/catalogue";
import type { Product } from "src/products";

export const importCatalogue = async (
  queryClient: QueryClient,
  items: Product[],
) => {
  replaceCatalogue(items);
  await queryClient.invalidateQueries({ queryKey: ["scout"] });
};
```

- Scout does not watch the collection. Bump the revision in the same function that writes, as `replaceCatalogue` and `addProduct` do. A write is any of these:
  - `setCollection` or `add`
  - `remove` or `removeAt`
  - a change to the Fuse options
- A search always runs against the instance as it is now. The revision only decides which query key, and so which cache entry, it belongs to.
- A mounted query keeps its key until its component renders again, so invalidate `["scout"]` after a write when the screen must refresh at once.

## Common Mistakes

### HIGH: A searchable or profile field that is not a Fuse key

Wrong:

```ts
import Fuse from "fuse.js";
import type { Product } from "src/products";

export const createEngine = (items: Product[]) =>
  new Fuse<Product>(items, { keys: ["name"] });
```

Correct:

```ts
import Fuse from "fuse.js";
import type { Product } from "src/products";

export const createEngine = (items: Product[]) =>
  new Fuse<Product>(items, { keys: ["name", "brand"] });
```

The index declares `searchable: ["name", "brand"]`, and the wrong instance indexes only `name`. That compiles, and every search on a profile that includes `brand`, the default one here, is refused with `configuration`, naming the profile and the field. Source: src/utils/getQueryFromRequest.ts.

### HIGH: Highlights without `includeMatches`

Wrong:

```ts
import Fuse from "fuse.js";
import type { Product } from "src/products";

export const createEngine = (items: Product[]) =>
  new Fuse<Product>(items, { keys: ["name", "brand"] });
```

Correct:

```ts
import Fuse from "fuse.js";
import type { Product } from "src/products";

export const createEngine = (items: Product[]) =>
  new Fuse<Product>(items, { keys: ["name", "brand"], includeMatches: true });
```

Fuse reports match ranges only when it is built with `includeMatches`, so `.highlight("name")` on the wrong instance is refused with `unsupported-feature` on every search. Turn it on wherever a screen highlights. Source: src/fuse.ts.

### HIGH: A revision that never changes

Wrong:

```ts
import { fuse } from "@priemskiyyy/scout-fuse";
import Fuse from "fuse.js";
import type { Product } from "src/products";

const engine = new Fuse<Product>([], { keys: ["name", "brand"] });

export const adapter = fuse({ index: engine, revision: () => 1 });
```

Correct:

```ts
import { fuse } from "@priemskiyyy/scout-fuse";
import Fuse from "fuse.js";
import type { Product } from "src/products";

const engine = new Fuse<Product>([], { keys: ["name", "brand"] });

let revision = 0;

export const replaceCatalogue = (items: Product[]) => {
  engine.setCollection(items);
  revision += 1;
};

export const adapter = fuse({ index: engine, revision: () => revision });
```

A constant, or a value copied when the adapter is created, freezes every query key: `setCollection` swaps the data, but cached searches keep rendering the old collection until they go stale or are invalidated. Read the live counter inside the function, and bump it in every write path. Source: src/fuse.ts.

### MEDIUM: A narrower profile with extended or token search

With `useExtendedSearch: true` or `useTokenSearch: true`, a typed query on a profile such as `autocomplete: { searchable: ["name"] }` is refused with `unsupported-feature` when the instance is keyed on `name` and `brand`. Only the empty box still browses. Build a second instance keyed only on `name` and bind it to a separate index, or drop the narrower profile. Source: src/utils/getQueryFromRequest.ts.

### MEDIUM: Expecting facets or provider options

Facets are refused with `unsupported-feature`. The provider options type is `never`, so `.provider()` takes nothing. Configure matching on the instance with `threshold`, `ignoreLocation` and key weights, and use Orama when the screen needs facet counts. Source: src/fuse.ts.

## Completion

- Every field in `searchable` and in each profile appears in the instance's `keys`. If a search is refused with `configuration`, add the field its message names to `keys` and rebuild the instance.
- A typed search that calls `.highlight()` returns parts with `matched: true`. If it is refused with `unsupported-feature`, build the instance with `includeMatches: true`.
- The same search's `key()` differs before and after each write to the collection. If it does not, bump the revision in the function that writes.
- No search on this index calls `.facets()` or `.provider()`. If one does, move facet counts to an Orama index and matching options onto the Fuse instance.

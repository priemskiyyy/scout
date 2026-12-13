---
name: fuse-adapter
description: "Use when binding a Scout index to a Fuse.js instance
  (@priemskiyyy/scout-fuse) for fuzzy search in process: fuse({ index,
  revision }), Fuse keys that cover every searchable and profile field,
  includeMatches for highlights, profiles over fewer keys and the extended
  and token search refusal, a corpus revision bumped after setCollection,
  add or remove, filters and sorts evaluated over every match, no facets and
  no provider options."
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

Fuse returns every match, so the adapter filters with Scout's portable filter, sorts all matches and then cuts the page: totals are exact. Fuse's only per-search option is a result limit and pages are Scout's, so there are no provider options; matching is configured on the instance. Fuse has no facet index, so facets are refused.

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

`fuse.js` 7 is a peer dependency and the instance is yours; disposing Scout leaves it usable. `revision` is read whenever a query key is built and becomes the fingerprint `fuse:<revision>`, so change it whenever the documents or the Fuse options change; a search always runs against the instance as it is now.

## Core Patterns

### Build the instance for what the declaration asks

- **Keys.** Every `searchable` field, and every field a profile searches, must be a Fuse key; a missing one is refused with `configuration` when a search uses it. Fuse keys are fixed at construction.
- **Highlights.** `highlightable` fields need `includeMatches: true`; without it, `.highlight()` is refused with `unsupported-feature` rather than inventing ranges. Match ranges become `{ text, matched }` parts, and an array field keeps the element index in the fragment's `path`.
- **Profiles.** A profile that searches every key is Fuse's own search; one over fewer keys becomes `{ $or: [{ name: query }] }`. With `useExtendedSearch` or `useTokenSearch` on, that narrower profile is refused with `unsupported-feature` for any query that is not blank.
- **Order.** `relevance` keeps Fuse's score order (collection order with `shouldSort: false`). A declared sort compares numbers numerically and strings by code unit, puts a missing field last in either direction, and keeps Fuse's order on ties.

### Browse with an empty query

An empty or blank query is Fuse's own browse: every document, in collection order, then the filter and sort. No extra option is needed, unlike MiniSearch.

### Bump the revision with every write

Scout does not watch the collection. Bump the revision in the same function that calls `setCollection`, `add`, `remove` or `removeAt`, or that changes the Fuse options, as `replaceCatalogue` and `addProduct` do. A mounted query keeps its key until its component renders again, so also invalidate `["scout"]` after a write when the screen must refresh at once.

## Common Mistakes

### HIGH: A searchable or profile field that is not a Fuse key

`searchable: ["name", "brand"]` over `new Fuse(items, { keys: ["name"] })` compiles, and every search on a profile that includes `brand` (the default one here) is refused with `configuration`, naming the profile and the field. Build the instance with every field the index and its profiles search. Source: src/utils/getQueryFromRequest.ts.

### HIGH: Highlights without `includeMatches`

`.highlight("name")` on an instance built without `includeMatches: true` is refused with `unsupported-feature`, every time. Turn it on where the screen highlights. Source: src/fuse.ts.

### HIGH: A revision that never changes

`revision: () => 1`, or a value copied at creation, freezes every query key: `setCollection` swaps the data, but cached searches keep rendering the old collection until they go stale or are invalidated. Read the live counter inside the function and bump it in every write path. Source: src/fuse.ts.

### MEDIUM: A narrower profile with extended or token search

With `useExtendedSearch: true` or `useTokenSearch: true`, a typed query on a profile such as `autocomplete: { searchable: ["name"] }` over a Fuse instance keyed on `name` and `brand` is refused with `unsupported-feature`; only the empty box still browses. Build a second instance keyed only on `name` and bind it to a separate index, or drop the narrower profile. Source: src/utils/getQueryFromRequest.ts.

### MEDIUM: Expecting facets or provider options

Facets are refused with `unsupported-feature`, and the provider option type is `never`, so `.provider()` takes nothing. Configure matching (`threshold`, `ignoreLocation`, weights on keys) on the instance; use Orama when the screen needs facet counts. Source: src/fuse.ts.

## Completion

- Every searchable and profile field is a Fuse key, and `includeMatches` is on wherever the index declares highlights.
- Every write to the collection bumps the revision.
- No search on this index requests facets or provider options.

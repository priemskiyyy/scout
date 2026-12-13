---
name: typesense-adapter
description: "Use when binding a Scout index to Typesense
  (@priemskiyyy/scout-typesense): typesense({ client, collection, profiles }),
  a SearchClient with a search-only or scoped search key, a collection schema
  that serves the declared filters, facets and sorts, prefix profiles,
  TypesenseSearchOptions through .provider() (num_typos, max_facet_values,
  include_fields, search_cutoff_ms), estimated totals, grouped searches
  through the native client, and the 250 hit page and three field sort
  limits."
metadata:
  purpose: "Teach how to serve a Scout index from one Typesense collection: what the collection schema and key must allow, what Scout translates, what Typesense refuses, and which provider options break validation or counts."
  type: sub-skill
  library: "@priemskiyyy/scout-typesense"
  library_version: "0.1.0"
sources:
  - src/typesense.ts
  - src/types/TypesenseAdapterOptions.ts
  - src/types/TypesenseSearchOptions.ts
  - src/utils/getSearchParameters.ts
  - src/utils/getFilterByFromFilter.ts
  - src/utils/getTotalEntriesCountFromResponse.ts
  - src/utils/getFacetsFromResponse.ts
  - src/utils/constants/limits.ts
  - src/utils/constants/parameters.ts
  - priemskiyyy/scout:docs/adapters.md
  - priemskiyyy/scout:docs/security.md
requires:
  - "@priemskiyyy/scout#declare-indexes"
---

# Typesense adapter

Read `@priemskiyyy/scout#declare-indexes` first: the index says what a search can do, and this adapter only says how Typesense does it.

## Setup

```ts
/// <reference types="vite/client" />
import { Scout } from "@priemskiyyy/scout";
import { typesense } from "@priemskiyyy/scout-typesense";
import { SearchClient } from "typesense";
import { products } from "src/products";

const client = new SearchClient({
  nodes: [{ host: "search.example.com", port: 443, protocol: "https" }],
  apiKey: import.meta.env.VITE_TYPESENSE_SEARCH_KEY,
});

export const scout = new Scout({
  indexes: { products },
  adapters: {
    products: typesense({
      client,
      collection: "products",
      profiles: { autocomplete: { prefix: true }, default: { prefix: false } },
    }),
  },
});
```

`typesense` is a peer dependency and the client is yours: pass a `SearchClient` (or a `Client`) built with a search-only or scoped key, never the admin key. The adapter never closes it, and `scout.index("products").native` hands it back. `collection` is the fingerprint, so it joins every query key; the key never does. `profiles` is keyed by the index's profile names and sets only `prefix` (whether the last token may match as a prefix, on by default in Typesense); the fields a profile searches come from the index.

## Core Patterns

### Create the collection the declaration needs

```ts
import { Client } from "typesense";

export const createProductsCollection = (adminKey: string) =>
  new Client({
    nodes: [{ host: "search.example.com", port: 443, protocol: "https" }],
    apiKey: adminKey,
  })
    .collections()
    .create({
      name: "products",
      fields: [
        { name: "name", type: "string" },
        { name: "brand", type: "string", facet: true, sort: true },
        { name: "price", type: "float" },
        { name: "inStock", type: "bool" },
        { name: "tags", type: "string[]", facet: true },
      ],
    });
```

Scout cannot see the collection schema. Every `searchable` and `filterable` field must be indexed, every `facetable` field needs `facet: true`, and a string field used in a declared sort needs `sort: true` (numbers sort without it). Field names are the declaration's field names. A mismatch only shows when a search runs, as a `provider` error with Typesense's message on `cause`, and it fails the same way on every retry.

### Know what reaches Typesense

The query goes to `q`, an empty query as `*`, and the profile's fields to `query_by`. The filter becomes one `filter_by` string: `eq` is exact `:=`, never the token matching `:`, string values are backtick quoted and escaped, groups are parenthesised, and a negation is pushed down to the fields because Typesense negates a field and never a group. A sort becomes `sort_by` (relevance sends none). Pages are one-based on both sides. `found` is an exact total, or `"estimated"` when `search_cutoff` reports the engine stopped early. `facet_counts[].sampled` becomes `exhaustive: false`. Highlight markers are minted per search and split into parts. The signal reaches the SDK's `abortSignal`, so an abort stops the request on the wire. `search_time_ms` is `took`.

### Tune with provider options

```ts
import { scout } from "src/search";

const search = scout
  .index("products")
  .search("wireless")
  .facets("brand")
  .provider({
    num_typos: 1,
    max_facet_values: 50,
    prioritize_exact_match: true,
  });
```

`.provider()` takes `TypesenseSearchOptions`: the search parameters minus the ones the adapter writes (`q`, `query_by`, `prefix`, `filter_by`, `sort_by`, `facet_by`, `page`, `per_page`, `highlight_fields`, `highlight_start_tag`, `highlight_end_tag`) and minus `group_by`. A JavaScript caller that sets a written key is refused with `configuration`. Typesense lists only the top 10 values of a facet unless `max_facet_values` says more; `exhaustive` reports whether counts were sampled, not whether every value was listed. `search_cutoff_ms` lets Typesense stop early, which turns the total into `"estimated"`.

### Scope the key per tenant on the server

```ts
import { Client } from "typesense";

export const createTenantSearchKey = (
  adminKey: string,
  searchKey: string,
  tenantId: string,
) =>
  new Client({
    nodes: [{ host: "search.example.com", port: 443, protocol: "https" }],
    apiKey: adminKey,
  })
    .keys()
    .generateScopedSearchKey(searchKey, {
      filter_by: `tenantId:=${tenantId}`,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
    });
```

A scoped key embeds `filter_by` in the key, so Typesense applies it whatever the browser sends. Mint it on your server, hand it to the client, and build a `Scout` from it per session; when the tenant changes, dispose and rebuild (`@priemskiyyy/scout#scout-lifecycle`). A `.where()` on `tenantId` is a request the user can change.

### Use the native client for grouped searches

`group_by` answers with `grouped_hits`, a result shape Scout does not map, so it is left out of the provider type and refused with `unsupported-feature`; a preset that turns grouping on is refused when the answer arrives. Call `scout.index("products").native.collections("products").documents().search({ ..., group_by: "brand" }, {})` for one, and accept that it has no Scout validation, accuracy or query key.

## Common Mistakes

### HIGH: A collection schema that does not serve the declaration

Declaring `facetable: { brand: "string" }` over a field without `facet: true`, or a sort over a string field without `sort: true`, compiles and fails at search time with a `provider` error from Typesense. Create the collection from the declaration's field lists and run each declared facet and sort once against it. Source: README.md#what-it-translates.

### HIGH: Trimming documents with `include_fields` or `exclude_fields`

`.provider({ exclude_fields: "tags" })` returns documents without a schema field, so every hit fails validation: the search rejects with `validation`, or every hit is dropped under `validate: "skip"`. Keep every field the schema requires, or narrow the schema to what the screen returns. Source: src/utils/getSearchParameters.ts.

### HIGH: The admin key in the browser, or the key in identity

A browser client holds a search-only or scoped key only, because anyone can read it from the bundle. The fingerprint is the collection name and carries no key; a key or tenant id passed through `.provider()` would reach every query key, log and devtools panel. Source: docs/security.md#use-the-engines-restricted-credentials.

### MEDIUM: Assuming every facet value is listed

A brand filter rendered from `result.facets.brand.values` shows 10 brands by default even when `exhaustive` is `true`. Pass `max_facet_values` through `.provider()` when the screen lists every value. Source: src/utils/getFacetsFromResponse.ts.

### MEDIUM: Pages above 250 or sorts over more than three fields

`.page({ size: 500 })` and a declared sort with four fields are refused with `unsupported-feature` before anything is sent, every time. Page through with an infinite query; keep Typesense sorts to three fields. Source: src/utils/constants/limits.ts.

## Completion

- The collection indexes every searchable and filterable field, marks facets `facet: true` and sorted strings `sort: true`, and each declared facet, sort and profile has run once against it.
- The browser holds a search-only or scoped key, and no key appears in `search.key()`.
- Provider options never drop a schema field, and `max_facet_values` covers what the screen lists.

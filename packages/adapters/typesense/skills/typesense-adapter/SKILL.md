---
name: typesense-adapter
description: "Use when serving a Scout index from a Typesense collection with
  @priemskiyyy/scout-typesense: creating a collection schema that serves the
  declared filters, facets and sorts, giving the browser a search-only or
  per-tenant scoped key, tuning typos, facet value counts and cutoffs through
  provider options, running grouped searches, or fixing provider errors,
  failed validation and refused page sizes or sorts. Not for declaring the
  index (declare-indexes) or deciding where the Scout instance lives
  (scout-lifecycle)."
metadata:
  purpose: "Teach how to serve a Scout index from one Typesense collection: what the collection schema and key must allow, what Scout translates, what Typesense refuses, and which provider options break validation or counts."
  type: sub-skill
  library: "@priemskiyyy/scout-typesense"
  library_version: "0.1.1"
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

## Rules

- Create the collection from the declaration's field lists, with `facet: true` and `sort: true` where the declaration needs them (see Create the collection the declaration needs).
- Give the browser a search-only or scoped key, never the admin key, and scope the tenant into the key on the server (see Scope the key per tenant on the server).
- Keep every schema field in the answer, and raise `max_facet_values` when a screen lists every value (see Tune with provider options).
- Call the native client for grouped searches (see Use the native client for grouped searches).
- Keep pages at 250 hits or fewer, and sorts at three fields or fewer (see Common Mistakes).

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

- `typesense` is a peer dependency, and the client is yours. Pass a `SearchClient`, or a `Client`, built with a search-only or scoped key, never the admin key.
- The adapter never closes the client, and `scout.index("products").native` hands it back.
- `collection` is the fingerprint, so it joins every query key. The key never does.
- `profiles` is keyed by the index's profile names and sets only `prefix`: whether the last token may match as a prefix, which is on by default in Typesense. The fields a profile searches come from the index.

## Core Patterns

### Create the collection the declaration needs

Use this when creating or migrating the Typesense collection behind an index.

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

- Scout cannot see the collection schema. Every `searchable` and `filterable` field must be indexed, under the declaration's field name.
- Every `facetable` field needs `facet: true`.
- A string field used in a declared sort needs `sort: true`. Numbers sort without it.
- A mismatch only shows when a search runs, as a `provider` error with Typesense's message on `cause`, and it fails the same way on every retry.

### Know what reaches Typesense

Use this when reading a request in Typesense's logs, or deciding what a provider option can still change.

```ts
import { scout } from "src/search";

const search = scout
  .index("products")
  .search("")
  .where((product, { not, or }) =>
    not(or(product.brand.eq("Acme"), product.inStock.eq(false))),
  )
  .sort("priceAsc")
  .page({ current: 2, size: 20 });
```

| What Scout sends     | What Typesense receives                                            |
| -------------------- | ------------------------------------------------------------------ |
| The query            | `q`, with an empty query sent as `*`                               |
| The profile's fields | `query_by`                                                         |
| The filter           | One `filter_by` string                                             |
| The sort             | `sort_by`, or nothing for relevance                                |
| The page             | One-based page numbers, as in Scout                                |
| The signal           | The SDK's `abortSignal`, so an abort stops the request on the wire |

| What Typesense answers   | What Scout reports                                                          |
| ------------------------ | --------------------------------------------------------------------------- |
| `found`                  | An exact total, or `"estimated"` when `search_cutoff` reports an early stop |
| `facet_counts[].sampled` | `exhaustive: false`                                                         |
| Highlighted text         | Parts, split on markers minted for each search                              |
| `search_time_ms`         | `took`                                                                      |

- `eq` becomes the exact `:=` in `filter_by`. It never uses the token matching `:`. Typesense still ignores letter case, accents and punctuation in it, so `C++` also finds `C` unless the collection lists the character in `symbols_to_index`.
- String values are backtick quoted, nothing in a value can end its quotes, and groups are parenthesised.
- A negation is pushed down to the fields, because Typesense negates a field and never a group. A negated range finds every document that the range does not, also one without the field.
- An empty string cannot be filtered by, and is refused with `unsupported-feature`. So is a value of which the collection keeps no character, such as `---`, unless `symbols_to_index` lists it. For a value without a plain letter or digit the adapter sends one more request with `per_page: 0` beside the search, and a second, slower one when no document has the value.
- Of a word Typesense compares only 100 bytes, so two long tokens or addresses that begin alike are equal to it. For a value with a longer word the adapter reads that one field of up to 250 found documents beside the search, and refuses with `unsupported-feature` when another value is among them or when there are more. Filter by an id or a hash in a field of its own instead, and give a field in Japanese, Chinese or Thai its `locale`.

### Tune with provider options

Use this when a screen needs Typesense behaviour Scout does not model, such as fewer typos or more facet values.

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

- `.provider()` takes `TypesenseSearchOptions`: the search parameters minus `group_by` and minus the ones the adapter writes. A JavaScript caller that sets a written one is refused with `configuration`. The adapter writes these:
  - `q`, `query_by` and `prefix`
  - `filter_by`, `sort_by` and `facet_by`
  - `page` and `per_page`
  - `highlight_fields`, `highlight_start_tag` and `highlight_end_tag`
- Typesense lists only the top 10 values of a facet unless `max_facet_values` says more.
- `exhaustive` is `true` when the list is shorter than `max_facet_values`, `"unknown"` when it is as long, because Typesense may have cut it, and `false` when Typesense counted more values or only a sample.
- `search_cutoff_ms` lets Typesense stop early, which turns the total into `"estimated"`.

### Scope the key per tenant on the server

Use this when one collection holds several tenants' documents.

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

- A scoped key embeds `filter_by` in the key, so Typesense applies it whatever the browser sends.
- Mint it on your server, hand it to the client, and build a `Scout` from it per session.
- When the tenant changes, dispose and rebuild (`@priemskiyyy/scout#scout-lifecycle`).
- A `.where()` on `tenantId` is a request the user can change.

### Use the native client for grouped searches

Use this when a screen groups hits by a field, such as one row per brand.

```ts
import { scout } from "src/search";

export const searchGroupedByBrand = (query: string) =>
  scout
    .index("products")
    .native.collections("products")
    .documents()
    .search({ q: query, query_by: "name", group_by: "brand" }, {});
```

- `group_by` answers with `grouped_hits`, a result shape Scout does not map. So it is left out of the provider type and refused with `unsupported-feature`.
- A preset that turns grouping on is refused when the answer arrives.
- The native call has no Scout validation, accuracy or query key.

## Common Mistakes

### HIGH: A collection schema that does not serve the declaration

Wrong:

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
        { name: "brand", type: "string" },
        { name: "price", type: "float" },
        { name: "inStock", type: "bool" },
        { name: "tags", type: "string[]" },
      ],
    });
```

Correct:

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

Declaring `facetable: { brand: "string" }` over a field without `facet: true` compiles, and so does a sort over a string field without `sort: true`. Both fail at search time with a `provider` error from Typesense, so create the collection from the declaration's field lists and run each declared facet and sort once against it. Source: README.md#what-it-translates.

### HIGH: Trimming documents with `include_fields` or `exclude_fields`

Wrong:

```ts
import { scout } from "src/search";

const search = scout
  .index("products")
  .search("wireless")
  .provider({ exclude_fields: "tags" });
```

Correct:

```ts
import { scout } from "src/search";

const search = scout.index("products").search("wireless");
```

`exclude_fields` returns documents without a schema field, so every hit fails validation: the search rejects with `validation`, or every hit is dropped under `validate: "skip"`. Keep every field the schema requires, or narrow the schema to what the screen returns. Source: src/utils/getSearchParameters.ts.

### HIGH: The admin key in the browser, or the key in identity

Wrong:

```ts
/// <reference types="vite/client" />
import { SearchClient } from "typesense";

export const client = new SearchClient({
  nodes: [{ host: "search.example.com", port: 443, protocol: "https" }],
  apiKey: import.meta.env.VITE_TYPESENSE_ADMIN_KEY,
});
```

Correct:

```ts
/// <reference types="vite/client" />
import { SearchClient } from "typesense";

export const client = new SearchClient({
  nodes: [{ host: "search.example.com", port: 443, protocol: "https" }],
  apiKey: import.meta.env.VITE_TYPESENSE_SEARCH_KEY,
});
```

Anyone can read a browser key from the bundle, so the browser holds a search-only or scoped key only. The fingerprint is the collection name and carries no key, but a key or tenant id passed through `.provider()` would reach every query key, log and devtools panel. Source: docs/security.md#use-the-engines-restricted-credentials.

### MEDIUM: Assuming every facet value is listed

A brand filter rendered from `result.facets.brand.values` shows 10 brands by default, with `exhaustive: "unknown"` or `false`. Pass `max_facet_values` through `.provider()` when the screen lists every value. Source: src/utils/getFacetsFromResponse.ts.

### MEDIUM: Pages above 250 or sorts over more than three fields

`.page({ size: 500 })` and a declared sort with four fields are refused with `unsupported-feature` before anything is sent, every time. Page through with an infinite query, and keep Typesense sorts to three fields. Source: src/utils/constants/limits.ts.

## Completion

- Each declared facet, sort and profile has run once against the collection without a `provider` error. If one fails, fix the field its message names: index it, or add `facet: true` or `sort: true`.
- The key in the browser bundle is a search-only or scoped key. If it is the admin key, replace it with a search-only key, or a scoped key minted on the server.
- `search.key()` holds no API key and no tenant id. If one appears, take it out of `.provider()` and scope it into the key instead.
- Every search returns hits without a `validation` error. If hits fail validation, drop `include_fields` and `exclude_fields` from the provider options.
- A facet list shows every value the screen needs. If values are missing, raise `max_facet_values`.

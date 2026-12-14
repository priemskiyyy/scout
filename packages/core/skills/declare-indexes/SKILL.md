---
name: declare-indexes
description: "Use when declaring what a Scout search index holds and allows with
  @priemskiyyy/scout: typing searches from a Zod, Valibot or ArkType schema,
  naming sorts and profiles, binding each index to a search engine adapter,
  serving one declaration from several engines, deciding what happens to a
  document that fails the schema, or fixing compile errors about undeclared
  fields, sorts, profiles or adapters. Not for building or running searches
  (build-searches) or deciding where the Scout instance lives
  (scout-lifecycle)."
metadata:
  purpose: "Teach how to declare an index as the portable contract every search is typed from, and how to bind exactly one adapter to each index, so that undeclared fields, sorts and engines fail at compile time instead of at a call site."
  type: core
  library: "@priemskiyyy/scout"
  library_version: "0.1.1"
sources:
  - src/utils/defineIndex.ts
  - src/utils/Scout.ts
  - src/types/IndexDefinition.ts
  - src/types/FilterField.ts
  - src/utils/internal/validateDocument.ts
  - priemskiyyy/scout:docs/indexes.md
  - priemskiyyy/scout:docs/profiles-and-sorts.md
  - priemskiyyy/scout:docs/getting-started.md
requires: []
---

# Declaring indexes

An index is the contract between the application and whichever engine serves it. It declares the document schema, a stable id, and what a search may do with each field. Every operator, facet key, highlight key, sort name and profile name a search offers is derived from it, so declare it once and let the types flow. Never write result types by hand.

## Rules

- Declare each index once, in its own module, with no engine and no credential (see Setup).
- Declare every field, facet, highlight, sort and profile a screen uses, and let the compiler refuse the rest (see Declare what screens use).
- Use the document's own primary key as `id` (see Common Mistakes).
- Bind exactly one adapter per index, and key adapter tuning by the index's profile and sort names (see Bind exactly one adapter per index).
- Change the engine's own schema together with the declaration, because Scout configures no engine (see Common Mistakes).
- Keep the schema synchronous, and show `result.skipped` when documents may be dropped (see Decide what an invalid document does).

## Setup

```ts
// src/products.ts
import { index } from "@priemskiyyy/scout";
import { z } from "zod";

export const Product = z.object({
  id: z.string(),
  name: z.string(),
  brand: z.string(),
  price: z.number(),
  inStock: z.boolean(),
  tags: z.array(z.string()),
});

export type Product = z.infer<typeof Product>;

export const products = index({
  schema: Product,
  id: (product) => product.id,
  searchable: ["name", "brand"],
  filterable: ["brand", "price", "inStock", "tags"],
  facetable: { brand: "string", tags: "string" },
  highlightable: ["name"],
  sorts: { priceAsc: { price: "asc" }, priceDesc: { price: "desc" } },
  profiles: { autocomplete: { searchable: ["name"] } },
});
```

```ts
// src/search.ts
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
  adapters: { products: typesense({ client, collection: "products" }) },
});
```

- Keep the declaration in its own module. It names no engine and holds no credential, so a per-session factory, a server request and a test can all import it without building the application's client.
- Only `schema`, `id` and `searchable` are required. `index()` copies and freezes what it is given and opens nothing.
- `new Scout` opens nothing and sends nothing either. Read scout-lifecycle before deciding where the instance lives, because a search-only key in a module singleton is only right for a public catalogue.
- The `vite/client` reference types `import.meta.env`, as a Vite application's `vite-env.d.ts` already does.

| Key             | What it unlocks on a search                                                       |
| --------------- | --------------------------------------------------------------------------------- |
| `schema`        | A typed and validated `hit.document`; every other key is checked against it       |
| `id`            | `hit.id`, the stable identity of a document across pages and refetches            |
| `searchable`    | The fields the query text runs against; text fields only, a string or string list |
| `filterable`    | The field objects in `.where()`, with operators chosen from each field's type     |
| `facetable`     | `.facets(name)` and `result.facets[name]`, with values decoded to the stated type |
| `highlightable` | `.highlight(name)` and `hit.highlights[name]` as text parts                       |
| `sorts`         | `.sort(name)`; `"relevance"` always exists and is the default                     |
| `profiles`      | `.profile(name)` over other fields; `"default"` searches `searchable`             |
| `validate`      | `"error"` (the default) fails a search on a bad document; `"skip"` drops it       |

## Core Patterns

### Declare what screens use, and let the compiler enforce it

Use this when adding a filter, facet, highlight, sort or profile to a screen: declare it first, then search with it.

```ts
import { scout } from "src/search";

const result = await scout
  .index("products")
  .search("boots")
  .where((product, { and }) =>
    and(product.price.lte(200), product.tags.eq("waterproof")),
  )
  .facets("brand")
  .execute();

const brands = result.facets.brand.values.map(({ value, count }) => ({
  value,
  count,
}));
```

| Field type    | Operators a filter offers                                                      |
| ------------- | ------------------------------------------------------------------------------ |
| String        | `eq`, `neq`, `in` and `notIn`                                                  |
| Boolean       | `eq` and `neq`                                                                 |
| Number        | The string operators, plus `gt`, `gte`, `lt`, `lte` and an inclusive `between` |
| Array         | The operators of its element type                                              |
| Anything else | None                                                                           |

- `product.price.lte` exists because `price` is a number and filterable.
- On an array field, `tags.eq("waterproof")` means "contains".
- A `Date` or an object field offers no operators. Store a timestamp as a number to filter or sort by it.
- `result.facets.brand` exists only because the search requested it. `facets: { brand: "number" }` does not compile, because `brand` holds strings.

### Name sorts and profiles once

Use this when a screen offers a sort order or a narrower search mode such as autocomplete.

```ts
import { index } from "@priemskiyyy/scout";
import { Product } from "src/products";

export const catalogue = index({
  schema: Product,
  id: (product) => product.id,
  searchable: ["name", "brand"],
  sorts: {
    priceAsc: { price: "asc" },
    cheapestByName: { price: "asc", name: "asc" },
  },
  profiles: { autocomplete: { searchable: ["name"] } },
});
```

- A sort lists fields in priority order, each `"asc"` or `"desc"`. `cheapestByName` breaks price ties by name.
- A profile lists the fields its query runs against.
- `relevance` and `default` are built in, so declaring either is a compile error.
- A sort with no fields, `{}`, is the one mistake the types cannot express: `index()` throws a `ScoutError` with code `configuration` on the spot.

### Bind exactly one adapter per index

Use this when constructing a `Scout`, including one that serves the same declaration from a different engine.

```ts
import { Scout } from "@priemskiyyy/scout";
import { fuse } from "@priemskiyyy/scout-fuse";
import Fuse from "fuse.js";
import { products } from "src/products";
import type { Product } from "src/products";

export const createOfflineScout = (documents: Product[]) => {
  const engine = new Fuse(documents, {
    keys: ["name", "brand"],
    includeMatches: true,
  });

  return new Scout({
    indexes: { products },
    adapters: { products: fuse({ index: engine, revision: () => 1 }) },
  });
};
```

- The keys of `adapters` must be exactly the keys of `indexes`. A missing or extra adapter is a compile error, and a `configuration` error from the constructor for a caller the compiler cannot see.
- The declaration does not change between engines, so the same `products` serves a Typesense `Scout` online and a Fuse.js `Scout` offline.
- What an engine cannot do, such as facets on Fuse.js, is refused when a search asks for it, never silently dropped.

### Configure the engine by the index's names

Use this when tuning an engine per profile, or when the engine serves sorts from its own configuration.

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

- Adapter tuning is keyed by the index's profile names.
- An engine that serves sorts from its own configuration, such as Algolia replicas, is keyed by sort names.
- The constructor refuses tuning for a profile or sort the index never declared, because that typo would otherwise do nothing.
- The constructor also refuses a sort configuration that leaves out one of the declared sorts.

### Decide what an invalid document does

Use this when the engine may hold documents that no longer match the schema.

```ts
import { index } from "@priemskiyyy/scout";
import { Product } from "src/products";

export const tolerantProducts = index({
  schema: Product,
  id: (product) => product.id,
  searchable: ["name"],
  validate: "skip",
});
```

- Every hit is validated before it becomes a `SearchHit`. There is no mode without validation: the schema is what turns the engine's `unknown` into `Product`.
- With the default `"error"`, one bad document rejects the search with code `validation`, and the schema's issues are on `cause`.
- With `"skip"`, bad documents are dropped and counted on `result.skipped`. A page of 20 with `skipped: 3` shows 17 hits, so surface that number when it is not 0.

## Common Mistakes

### HIGH: Declaring a field the engine is not configured for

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
      fields: [{ name: "brand", type: "string" }],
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
      fields: [{ name: "brand", type: "string", facet: true }],
    });
```

Declaring `facetable: { brand: "string" }` does not configure the engine, and Scout has no indexing or admin API, so the mismatch surfaces at search time as a `provider` error or an adapter refusal. Change the engine's schema alongside the declaration: a Typesense field needs `facet: true`, a Meilisearch index lists it in `filterableAttributes`, and an Orama schema needs the right property kind. Source: docs/indexes.md#filterable-facetable-and-highlightable.

### HIGH: An id that is not stable

Wrong:

```ts
import { index } from "@priemskiyyy/scout";
import { Product } from "src/products";

export const products = index({
  schema: Product,
  id: (product) => product.name,
  searchable: ["name"],
});
```

Correct:

```ts
import { index } from "@priemskiyyy/scout";
import { Product } from "src/products";

export const products = index({
  schema: Product,
  id: (product) => product.id,
  searchable: ["name"],
});
```

`hit.id` is the only handle on a result: lists, selections and `flattenHits` de-duplication key on it, and two hits with the same id are kept, not merged. A name, or anything derived from position, repeats or moves, so use the document's own primary key. Source: docs/indexes.md#the-document-id.

### HIGH: An asynchronous schema

Wrong:

```ts
import { index } from "@priemskiyyy/scout";
import { Product } from "src/products";

export const products = index({
  schema: Product.refine(
    async (product) => (await fetch(`/api/stock/${product.id}`)).ok,
  ),
  id: (product) => product.id,
  searchable: ["name"],
});
```

Correct:

```ts
import { index } from "@priemskiyyy/scout";
import { Product } from "src/products";

export const products = index({
  schema: Product,
  id: (product) => product.id,
  searchable: ["name"],
});
```

A schema with async refinements answers with a promise, which Scout treats as a validation failure for every hit rather than awaiting it. Keep the index schema synchronous and validate asynchronously elsewhere, after the search. Source: src/utils/internal/validateDocument.ts.

### MEDIUM: Index names from runtime strings

`scout.index(name)` is typed by the keys of `indexes`. Casting a URL segment to reach it trades the compile error for a `configuration` error at runtime. Narrow the string to the declared names first. Source: src/utils/Scout.ts.

### MEDIUM: Hiding `skipped`

`validate: "skip"` keeps the page working when some documents are incomplete, but a page that silently holds fewer hits than its size looks like a pagination bug. Show or log `result.skipped`. Source: docs/indexes.md#invalid-documents.

## Completion

- `tsc` passes, and no declaration or search needs a cast. If a search needs one, add the field, facet, highlight, sort or profile to the declaration instead.
- Every filter, facet, highlight, sort and profile a screen uses appears in the declaration. If one is missing, the search does not compile: declare it.
- `new Scout(...)` constructs without throwing, which proves every index has an adapter and every adapter configuration names declared sorts and profiles. If it throws `configuration`, its message names the missing adapter or the undeclared name.
- One search per declared facet, highlight and sort runs against the real engine without a `provider` error. On `provider`, fix the engine's schema. On `unsupported-feature`, that engine cannot serve the feature: drop it from the screen or change the engine.
- Next: read build-searches for running searches, and scout-lifecycle for where the instance lives.

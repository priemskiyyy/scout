---
name: declare-indexes
description: 'Use when declaring a Scout search index or binding engines to it
  (@priemskiyyy/scout): index({ schema, id, searchable, filterable, facetable,
  highlightable, sorts, profiles, validate }) with a Zod, Valibot or ArkType
  schema, new Scout({ indexes, adapters }), naming sorts and profiles, adapter
  configuration keyed by sort or profile name, validate "error" or "skip",
  serving one declaration from several engines, or fixing compile errors about
  undeclared fields, sorts, profiles or adapters. Not for building searches
  (build-searches) or disposing a Scout (scout-lifecycle).'
metadata:
  purpose: "Teach how to declare an index as the portable contract every search is typed from, and how to bind exactly one adapter to each index, so that undeclared fields, sorts and engines fail at compile time instead of at a call site."
  type: core
  library: "@priemskiyyy/scout"
  library_version: "0.1.0"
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

An index is the contract between the application and whichever engine serves it. It declares the document schema, a stable id, and what a search may do with each field. Every operator, facet key, highlight key, sort name and profile name a search offers is derived from it, so declare it once and let the types flow; never write result types by hand.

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

Keep the declaration in its own module: it names no engine and holds no credential, so a per-session factory, a server request and a test can all import it without building the application's client. Only `schema`, `id` and `searchable` are required. `index()` copies and freezes what it is given and opens nothing. `new Scout` opens nothing and sends nothing either; read scout-lifecycle before deciding where the instance lives, because a search-only key in a module singleton is only right for a public catalogue. The `vite/client` reference types `import.meta.env`, as a Vite application's `vite-env.d.ts` already does.

| Key             | What it unlocks on a search                                                   |
| --------------- | ----------------------------------------------------------------------------- |
| `schema`        | `hit.document` typed and validated; every other key is checked against it     |
| `id`            | `hit.id`, the stable identity of a document across pages and refetches        |
| `searchable`    | the fields the query text runs against; text fields only (string or string[]) |
| `filterable`    | the field objects in `.where()`, with operators chosen from each field's type |
| `facetable`     | `.facets(name)` and `result.facets[name]`, values decoded to the stated type  |
| `highlightable` | `.highlight(name)` and `hit.highlights[name]` as text parts                   |
| `sorts`         | `.sort(name)`; `"relevance"` always exists and is the default                 |
| `profiles`      | `.profile(name)` over other fields; `"default"` searches `searchable`         |
| `validate`      | `"error"` (default) fails a search on a bad document, `"skip"` drops it       |

## Core Patterns

### Declare what screens use, and let the compiler enforce it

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

`product.price.lte` exists because `price` is a number and filterable. A string field offers `eq`, `neq`, `in` and `notIn`; a boolean offers `eq` and `neq`; a number adds `gt`, `gte`, `lt`, `lte` and an inclusive `between`; an array field offers its element's operators, so `tags.eq("waterproof")` means "contains". A field of any other type, such as a `Date` or an object, offers no operators: store a timestamp as a number to filter or sort by it. `result.facets.brand` exists only because the search requested it, and `facets: { brand: "number" }` does not compile because `brand` holds strings.

### Name sorts and profiles once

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

A sort lists fields in priority order, each `"asc"` or `"desc"`; `cheapestByName` breaks price ties by name. A profile lists the fields its query runs against. `relevance` and `default` are built in, so declaring either is a compile error. A sort with no fields, `{}`, is the one mistake the types cannot express: `index()` throws a `ScoutError` with code `configuration` on the spot.

### Bind exactly one adapter per index

```ts
import { Scout } from "@priemskiyyy/scout";
import { fuse } from "@priemskiyyy/scout-fuse";
import Fuse from "fuse.js";
import { products } from "src/products";
import type { Product } from "src/products";

export const createOfflineScout = (documents: readonly Product[]) => {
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

The keys of `adapters` must be exactly the keys of `indexes`: a missing or extra adapter is a compile error, and a `configuration` error from the constructor for a caller the compiler cannot see. The declaration does not change between engines, so the same `products` serves a Typesense `Scout` online and a Fuse.js `Scout` offline. What an engine cannot do (facets on Fuse.js, for one) is refused when a search asks for it, never silently dropped.

### Configure the engine by the index's names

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

Adapter tuning is keyed by the index's profile names, and an engine that serves sorts from its own configuration (Algolia replicas) is keyed by sort names. The constructor refuses tuning for a profile or sort the index never declared, because that typo would otherwise do nothing, and refuses a sort configuration that leaves out one of the declared sorts.

### Decide what an invalid document does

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

Every hit is validated before it becomes a `SearchHit`. With the default `"error"`, one bad document rejects the search with code `validation`, the schema's issues on `cause`. With `"skip"`, bad documents are dropped and counted on `result.skipped`; a page of 20 with `skipped: 3` shows 17 hits, so surface that number when it is not 0. There is no mode without validation: the schema is what turns the engine's `unknown` into `Product`.

## Common Mistakes

### HIGH: Declaring a field the engine is not configured for

Declaring `facetable: { brand: "string" }` does not configure the engine. A Typesense collection still needs the field marked `facet: true`, a Meilisearch index still lists it in `filterableAttributes`, an Orama schema needs the right property kind. Scout has no indexing or admin API, so the mismatch surfaces at search time as a `provider` error or an adapter refusal. Change the engine's schema alongside the declaration. Source: docs/indexes.md#filterable-facetable-and-highlightable.

### HIGH: An id that is not stable

Wrong: `id: (product) => product.name`, or anything derived from position. `hit.id` is the only handle on a result; lists, selections and `flattenHits` de-duplication key on it, and two hits with the same id are kept, not merged. Use the document's own primary key. Source: docs/indexes.md#the-document-id.

### HIGH: An asynchronous schema

A schema with async refinements answers with a promise, which Scout treats as a validation failure for every hit rather than awaiting it. Keep the index schema synchronous and validate asynchronously elsewhere. Source: src/utils/internal/validateDocument.ts.

### MEDIUM: Index names from runtime strings

`scout.index(name)` is typed by the keys of `indexes`. Casting a URL segment to reach it trades the compile error for a `configuration` error at runtime. Narrow the string to the declared names first. Source: src/utils/Scout.ts.

### MEDIUM: Hiding `skipped`

`validate: "skip"` keeps the page working when some documents are incomplete, but a page that silently holds fewer hits than its size looks like a pagination bug. Show or log `result.skipped`. Source: docs/indexes.md#invalid-documents.

## Completion

- The declaration compiles with no casts, and each screen's filters, facets, highlights, sorts and profiles appear in it.
- `new Scout(...)` constructs without throwing, which proves every index has an adapter and every adapter configuration names declared sorts and profiles.
- One search per declared facet, highlight and sort runs against the real engine without a `provider` error; a refusal (`unsupported-feature`) means the engine cannot serve that feature.
- Next: build-searches for running searches, scout-lifecycle for where the instance lives.

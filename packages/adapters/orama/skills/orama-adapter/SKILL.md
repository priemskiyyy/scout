---
name: orama-adapter
description: "Use when binding a Scout index to an in-process Orama database
  (@priemskiyyy/scout-orama): orama({ db, search, revision, profiles }) with
  Orama's own search function, an Orama schema whose property kinds serve the
  declared filters, facets and sorts (enum for filtered strings, number for
  ranges), a corpus revision bumped after every insert, update, remove or
  load, boost, tolerance and threshold profiles, no provider options, no
  highlights, and no cancellation."
metadata:
  purpose: "Teach how to serve a Scout index from an Orama database in the same process: which Orama property kinds each declared capability needs, and how the revision keeps cached results in step with a corpus Scout cannot watch."
  type: sub-skill
  library: "@priemskiyyy/scout-orama"
  library_version: "0.1.0"
sources:
  - src/orama.ts
  - src/types/OramaSearchAdapterOptions.ts
  - src/types/OramaSearchProfile.ts
  - src/utils/getSearchParameters.ts
  - src/utils/getWhereFromFilter.ts
  - src/utils/getSortByFromSort.ts
  - src/utils/getFacetDefinitionsFromFields.ts
  - priemskiyyy/scout:docs/adapters.md
requires:
  - "@priemskiyyy/scout#declare-indexes"
---

# Orama adapter

Read `@priemskiyyy/scout#declare-indexes` first: the index says what a search can do, and this adapter only says how Orama does it.

Orama runs in the process that searches it: no network, no key, and no way to cancel. The database and Orama's `search` function are injected, so the adapter imports no Orama code and cannot disagree with your installed version.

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
  searchable: ["name", "tags"],
  filterable: ["brand", "price", "inStock"],
  facetable: { brand: "string", tags: "string" },
  sorts: { priceAsc: { price: "asc" }, priceDesc: { price: "desc" } },
  profiles: { autocomplete: { searchable: ["name"] } },
});
```

```ts
// src/catalogue.ts
import { create, insertMultiple, remove, search } from "@orama/orama";
import { Scout } from "@priemskiyyy/scout";
import { orama } from "@priemskiyyy/scout-orama";
import { products } from "src/products";
import type { Product } from "src/products";

const db = create({
  schema: {
    name: "string",
    brand: "enum",
    price: "number",
    inStock: "boolean",
    tags: "string[]",
  },
});

let revision = 0;

export const addProducts = async (items: Product[]) => {
  await insertMultiple(db, items);
  revision += 1;
};

export const removeProduct = async (id: string) => {
  await remove(db, id);
  revision += 1;
};

export const scout = new Scout({
  indexes: { products },
  adapters: {
    products: orama({
      db,
      search,
      revision: () => revision,
      profiles: { autocomplete: { tolerance: 0 }, default: { tolerance: 1 } },
    }),
  },
});
```

`revision` is a function the adapter calls whenever a query key is built, and its value becomes the fingerprint `orama:<revision>`, so keys built after a write differ from the ones before it. A search always runs against the database as it is now; the revision only decides which cache entry it belongs to. `profiles` is keyed by the index's profile names and takes Orama's `boost`, `tolerance` and `threshold`; the properties a profile searches come from the index. The adapter takes no provider options: a JavaScript caller that sets one is refused with `configuration`, so tune through profiles.

## Core Patterns

### Choose Orama kinds from what the declaration does

| The declaration                       | The Orama property kind                                     |
| ------------------------------------- | ----------------------------------------------------------- |
| `filterable` string (brand, status)   | `enum`: a `string` is matched by token, so it is refused    |
| `filterable` with `gt`/`lt`/`between` | `number`, the only kind Orama orders                        |
| `filterable` boolean                  | `boolean`                                                   |
| `facetable`                           | `string`, `enum`, `boolean` or their arrays, never `number` |
| a sort                                | one `number`, `string` or `boolean` property                |
| `searchable`                          | `string` or `string[]`, never `enum`                        |

So one Orama property cannot be both searched and filtered by value: the query runs over `string` properties only, and a filter takes `enum`, `number` or `boolean`. That is why `brand` is filterable and not searchable above. A filter on a `string` or any array property is refused with `unsupported-feature`, because Orama would match "Acme" for `eq("Acme Audio")`; so is a range on an `enum` or `boolean`. A filter or facet on a property the Orama schema does not declare, or a filter value of the wrong type for its kind (such as `"199"` for a `number`), is refused with `configuration`. A sort over more than one field, or on a property that is missing or not a `number`, `string` or `boolean`, is refused with `unsupported-feature`. Nothing is filtered or sorted in JavaScript over a returned page.

### Bump the revision with every write

Scout does not watch the database. Bump the revision in the same function that inserts, updates, removes or loads, as `addProducts` and `removeProduct` do, so no write path can forget it. A forgotten bump keeps cached searches answering from the old corpus until they go stale or are invalidated; an extra bump only costs cache hits. The revision reaches query keys, so it is a counter or a content hash, never a credential.

### Refresh what is already on screen

```ts
import type { QueryClient } from "@tanstack/react-query";
import { addProducts } from "src/catalogue";
import type { Product } from "src/products";

export const importProducts = async (
  queryClient: QueryClient,
  items: Product[],
) => {
  await addProducts(items);
  await queryClient.invalidateQueries({ queryKey: ["scout"] });
};
```

The revision is read when a query key is built, which is when a component renders. A bump re-renders nothing, so a mounted list keeps its old key until something renders it again. Invalidate after the write (or keep the revision in state the screen reads) to refresh what is showing; the bump keeps every other cached search from being served stale later.

### Read results the way Orama counts them

Orama counts every match, so totals are exact. Facets are counted over every match too, but Orama lists only ten values of a `string` property and then reports `exhaustive: false`. A document without the property is counted under `""` (string, enum) or `false` (boolean). `took` is Orama's `elapsed`, converted to milliseconds.

## Common Mistakes

### HIGH: Filtering a property declared `string` in Orama

`.where((product) => product.brand.eq("Nimbus"))` over an Orama `brand: "string"` is refused with `unsupported-feature`. Declare filtered strings as `enum` in the Orama schema; keep `string` for text the query searches. Source: src/utils/getWhereFromFilter.ts.

### HIGH: Searching a property declared `enum` in Orama

`searchable: ["name", "brand"]` over an Orama `brand: "enum"` browses fine with an empty query and fails every typed query with `provider`, because Orama searches `string` properties only and rejects the others (`UNKNOWN_INDEX` on `cause`). Keep filtered properties out of `searchable` and every profile, or add a separate `string` field to search. Source: src/utils/getSearchParameters.ts.

### HIGH: A revision that never changes

`revision: () => 1`, or a value copied at creation (`const current = revision; orama({ revision: () => current })`), freezes every query key, so cached searches keep answering from the old corpus until they go stale or are invalidated, and with a long `staleTime` inserts stay invisible. Read the live counter inside the function and bump it in every write path. Source: src/orama.ts.

### HIGH: Asking Orama for highlights

`.highlight("name")` is refused with `unsupported-feature`, because Orama's keyword search reports no match offsets. Render plain text on an Orama-backed screen, or bind Fuse.js with `includeMatches` when highlights matter. Source: src/orama.ts.

### MEDIUM: Expecting an abort to stop the work

Orama takes no signal. An abort settles the caller at once and the search still runs to the end in the same thread, so a very large corpus searched on every keystroke still costs CPU; debounce input. Source: README.md#cancellation.

### MEDIUM: Browsing with a negation after removals

In Orama 3.1, a negated filter on an empty query also returns documents removed with `remove()`, as empty documents that fail Scout's schema check, and counts them in the total. Rebuild the database after removals when screens browse with `neq`, `notIn` or `not`. Source: README.md#oramas-own-quirks.

## Completion

- Each filtered string is an Orama `enum` that no profile searches, each ranged or sorted number a `number`, and no facet is a `number`.
- Every write path bumps the revision, and screens refresh after writes.
- No search on this index requests highlights or sets provider options.

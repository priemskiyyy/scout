---
name: orama-adapter
description: "Use when serving a Scout index from an Orama database in the
  same process with @priemskiyyy/scout-orama: choosing Orama property kinds so
  declared filters, facets and sorts work, tuning boost, tolerance and
  threshold per profile, keeping cached results current after inserts, updates
  and removals, refreshing a list already on screen, or fixing searches
  refused for a string filter, an enum search, highlights or provider options.
  Not for declaring the index (declare-indexes) or highlighting matches
  (fuse-adapter)."
metadata:
  purpose: "Teach how to serve a Scout index from an Orama database in the same process: which Orama property kinds each declared capability needs, and how the revision keeps cached results in step with a corpus Scout cannot watch."
  type: sub-skill
  library: "@priemskiyyy/scout-orama"
  library_version: "0.1.1"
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

## Rules

- Declare a filtered string as an Orama `enum`, and keep `string` for text the query searches (see Choose Orama kinds from what the declaration does).
- Keep filtered properties out of `searchable` and every profile (see Choose Orama kinds from what the declaration does).
- Tune through profiles, because this adapter takes no provider options (see Setup).
- Bump the revision in every function that writes, and invalidate the list on screen after a write (see Bump the revision and refresh what is on screen).
- Render plain text on an Orama-backed screen, because highlights are refused (see Common Mistakes).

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

- `revision` is a function the adapter calls whenever a query key is built. Its value becomes the fingerprint `orama:<revision>`, so keys built after a write differ from the ones before it.
- `profiles` is keyed by the index's profile names. Each profile takes Orama's `boost`, `tolerance` and `threshold`. The properties a profile searches come from the index.
- The adapter takes no provider options. A JavaScript caller that sets one is refused with `configuration`, so tune through profiles.

## Core Patterns

### Choose Orama kinds from what the declaration does

Use this when writing the Orama schema for an index, or when a filter, facet or sort is refused.

```ts
import { scout } from "src/catalogue";

const result = await scout
  .index("products")
  .search("trail")
  .where((product, { and }) =>
    and(
      product.brand.eq("Nimbus"),
      product.price.between(50, 150),
      product.inStock.eq(true),
    ),
  )
  .facets("brand")
  .sort("priceAsc")
  .execute();
```

| The declaration                           | The Orama property kind                                     |
| ----------------------------------------- | ----------------------------------------------------------- |
| `filterable` string, such as a brand      | `enum`, because a `string` is matched by token and refused  |
| `filterable` with `gt`, `lt` or `between` | `number`, the only kind Orama orders                        |
| `filterable` boolean                      | `boolean`                                                   |
| `facetable`                               | `string`, `enum`, `boolean` or their arrays, never `number` |
| A sort                                    | One `number`, `string` or `boolean` property                |
| `searchable`                              | `string` or `string[]`, never `enum`                        |

- One Orama property cannot be both searched and filtered by value. The query runs over `string` properties only. A filter takes `enum`, `number` or `boolean`. That is why `brand` is filterable and not searchable in Setup.
- A filter on a `string` or any array property is refused with `unsupported-feature`, because Orama would match "Acme" for `eq("Acme Audio")`. So is a range on an `enum` or `boolean`.
- A filter or facet on a property the Orama schema does not declare is refused with `configuration`. So is a filter value of the wrong type for its kind, such as `"199"` for a `number`.
- A sort over more than one field is refused with `unsupported-feature`, and so is a sort on a property that is missing or of another kind. Nothing is filtered or sorted in JavaScript over a returned page.

### Bump the revision and refresh what is on screen

Use this when anything inserts, updates, removes or loads documents.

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

- Scout does not watch the database. Bump the revision in the same function that inserts, updates, removes or loads, as `addProducts` and `removeProduct` do. A forgotten bump keeps cached searches answering from the old corpus until they go stale or are invalidated, and an extra bump only costs cache hits.
- A search always runs against the database as it is now, and the revision only decides which cache entry it belongs to. The revision reaches query keys, so make it a counter or a content hash, never a credential.
- The revision is read when a query key is built, which is when a component renders. A bump re-renders nothing, so a mounted list keeps its old key until something renders it again.
- Invalidate after the write, or keep the revision in state the screen reads, to refresh what is showing. The bump keeps every other cached search from being served stale later.

### Read results the way Orama counts them

Use this when rendering totals, facet counts or timing from an Orama-backed search.

```ts
import { scout } from "src/catalogue";

const result = await scout
  .index("products")
  .search("")
  .facets("brand")
  .execute();

const brandOptions = result.facets.brand.values.map(({ value, count }) => ({
  label: value === "" ? "No brand" : value,
  count,
}));

const isBrandListComplete = result.facets.brand.exhaustive === true;
```

- Orama counts every match, so totals are exact.
- Facets are counted over every match too, but Orama lists only ten values of a `string` property and then reports `exhaustive: false`.
- A document without the property is counted under `""` when the kind is a string or an enum, and under `false` when it is a boolean.
- `took` is Orama's `elapsed`, converted to milliseconds.

## Common Mistakes

### HIGH: Filtering a property declared `string` in Orama

Wrong:

```ts
import { create } from "@orama/orama";

export const db = create({
  schema: {
    name: "string",
    brand: "string",
    price: "number",
    inStock: "boolean",
    tags: "string[]",
  },
});
```

Correct:

```ts
import { create } from "@orama/orama";

export const db = create({
  schema: {
    name: "string",
    brand: "enum",
    price: "number",
    inStock: "boolean",
    tags: "string[]",
  },
});
```

`.where((product) => product.brand.eq("Nimbus"))` over the wrong schema is refused with `unsupported-feature`, because Orama matches a `string` by token. Declare filtered strings as `enum`, and keep `string` for text the query searches. Source: src/utils/getWhereFromFilter.ts.

### HIGH: Searching a property declared `enum` in Orama

Wrong:

```ts
import { index } from "@priemskiyyy/scout";
import { Product } from "src/products";

export const products = index({
  schema: Product,
  id: (product) => product.id,
  searchable: ["name", "brand"],
  filterable: ["brand", "price", "inStock"],
});
```

Correct:

```ts
import { index } from "@priemskiyyy/scout";
import { Product } from "src/products";

export const products = index({
  schema: Product,
  id: (product) => product.id,
  searchable: ["name", "tags"],
  filterable: ["brand", "price", "inStock"],
});
```

Orama searches `string` properties only, so over an Orama `brand: "enum"` the wrong declaration browses fine with an empty query and fails every typed query with `provider`. Keep filtered properties out of `searchable` and every profile, or add a separate `string` field to search. Source: src/utils/getSearchParameters.ts.

### HIGH: A revision that never changes

Wrong:

```ts
import { create, search } from "@orama/orama";
import { orama } from "@priemskiyyy/scout-orama";

const db = create({ schema: { name: "string", brand: "enum" } });

export const adapter = orama({ db, search, revision: () => 1 });
```

Correct:

```ts
import { create, insertMultiple, search } from "@orama/orama";
import { orama } from "@priemskiyyy/scout-orama";

const db = create({ schema: { name: "string", brand: "enum" } });

let revision = 0;

export const addDocuments = async (
  items: { name: string; brand: string }[],
) => {
  await insertMultiple(db, items);
  revision += 1;
};

export const adapter = orama({ db, search, revision: () => revision });
```

A constant, or a value copied at creation such as `const current = revision`, freezes every query key, so cached searches answer from the old corpus until they go stale or are invalidated. With a long `staleTime` inserts stay invisible, so read the live counter inside the function and bump it in every write path. Source: src/orama.ts.

### HIGH: Asking Orama for highlights

Wrong:

```ts
import { index } from "@priemskiyyy/scout";
import { Product } from "src/products";

export const products = index({
  schema: Product,
  id: (product) => product.id,
  searchable: ["name", "tags"],
  highlightable: ["name"],
});
```

Correct:

```ts
import { index } from "@priemskiyyy/scout";
import { Product } from "src/products";

export const products = index({
  schema: Product,
  id: (product) => product.id,
  searchable: ["name", "tags"],
});
```

Bound to Orama, every `.highlight("name")` the wrong declaration allows is refused with `unsupported-feature`, because Orama's keyword search reports no match offsets. Render plain text on an Orama-backed screen, or bind Fuse.js with `includeMatches` when highlights matter. Source: src/orama.ts.

### MEDIUM: Expecting an abort to stop the work

Orama takes no signal. An abort settles the caller at once, and the search still runs to the end in the same thread, so a very large corpus searched on every keystroke still costs CPU. Debounce the input. Source: README.md#cancellation.

### MEDIUM: Browsing with a negation after removals

In Orama 3.1, a negated filter on an empty query also returns documents removed with `remove()`. They come back as empty documents that fail Scout's schema check, and they are counted in the total. Rebuild the database after removals when screens browse with `neq`, `notIn` or `not`. Source: README.md#oramas-own-quirks.

## Completion

- One search that filters by every filterable field, requests every facet and runs every declared sort returns hits. If one is refused, change the Orama kind of the property its message names, using the table in Choose Orama kinds from what the declaration does.
- A typed query returns hits. If it rejects with `provider` and `UNKNOWN_INDEX` on its cause, a searched property is an Orama enum: take it out of `searchable` and every profile.
- After an import or a removal, the list on screen updates without a reload. If it does not, bump the revision in that write function and invalidate `["scout"]` after it.
- No search on this index calls `.highlight()` or `.provider()`. If one does, render plain text, and move the tuning into a profile.

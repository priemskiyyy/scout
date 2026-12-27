---
name: build-searches
description: "Use when building, running or reading a search with
  @priemskiyyy/scout: filtering with where and and, or, not, adding a filter
  only when a value is set, sorting, choosing a profile, requesting facets and
  highlights, paging, passing engine-specific options, cancelling with a
  signal, browsing with an empty query, showing totals, next pages, facet
  counts and highlighted text, or handling a ScoutError such as
  unsupported-feature. Not for declaring the index (declare-indexes) or
  caching searches (@priemskiyyy/scout-tanstack-query#query-searches)."
metadata:
  purpose: "Teach how to build an immutable Scout search, execute it with a signal, and read its result without discarding what the engine admitted about totals, pages, facets and highlights."
  type: core
  library: "@priemskiyyy/scout"
  library_version: "0.1.2"
sources:
  - src/types/SearchBuilder.ts
  - src/utils/internal/createSearchBuilder.ts
  - src/utils/internal/executeSearch.ts
  - src/utils/internal/getSearchPage.ts
  - src/types/SearchResult.ts
  - src/types/SearchTotal.ts
  - src/utils/ScoutError.ts
  - priemskiyyy/scout:docs/search-builder.md
  - priemskiyyy/scout:docs/filters.md
  - priemskiyyy/scout:docs/pagination.md
  - priemskiyyy/scout:docs/facets.md
  - priemskiyyy/scout:docs/highlights.md
  - priemskiyyy/scout:docs/troubleshooting.md
requires:
  - declare-indexes
---

# Building and reading searches

Read declare-indexes first: every name a search accepts comes from the index declaration.

`scout.index(name).search(text)` returns a builder, an immutable description of one search. Each method returns a new builder, and nothing is sent until `execute()`.

## Rules

- Keep the builder each method returns, because nothing changes in place (see Reassign the builder).
- In a UI, hand the builder to TanStack Query instead of calling `execute()` in an effect (see Common Mistakes).
- Outside a UI, pass a signal to every `execute()` and handle rejections by `error.code` (see Pass a signal to every execute).
- Filter, sort and facet in the search, never over the returned page (see Common Mistakes).
- Render totals by their accuracy, and treat a next page of `"unknown"` as "ask for one more page" (see Read the total and Page with page.next).
- Render highlights as text parts, never as HTML (see Render facets and highlights).

## Setup

```ts
import { scout } from "src/search";

const products = scout.index("products");

const controller = new AbortController();

const result = await products
  .search("wireless headphones")
  .where((product, { and, or }) =>
    and(
      product.inStock.eq(true),
      product.price.lte(300),
      or(product.brand.eq("Sony"), product.brand.eq("Bose")),
    ),
  )
  .sort("priceAsc")
  .facets("brand")
  .highlight("name")
  .page({ size: 20 })
  .execute({ signal: controller.signal });
```

- `scout.index("products")` returns the same frozen handle every time, so calling it in a render is fine.
- A fresh builder starts with the `"default"` profile, the `"relevance"` sort, no filters, facets or highlights, page 1 and a page size of 20.
- An empty query text browses: every document the filter allows, in the requested order.

## Core Patterns

### Reassign the builder; it never changes in place

Use this when a filter or option depends on a value that may be missing.

```ts
import { scout } from "src/search";

export const searchProducts = (
  text: string,
  brands: string[],
  maxPrice: number | null,
) => {
  let search = scout.index("products").search(text).page({ size: 20 });

  if (brands.length > 0) {
    search = search.where((product) => product.brand.in(brands));
  }

  if (maxPrice !== null) {
    search = search.where((product) => product.price.lte(maxPrice));
  }

  return search;
};
```

- A conditional filter is an ordinary `if`, and repeated `where` calls combine with AND.
- Filter operands and provider options are copied when added, so a stored builder never changes when the caller's array does, and two builders that describe the same search produce the same `key()`.
- `.facets()` and `.highlight()` accumulate, de-duplicate and sort their names. `.page()` keeps what it leaves out.
- `.query(text)` replaces the text on a stored builder.

### Compose filters inside one callback

Use this when a filter needs AND, OR or NOT across several fields.

```ts
import { scout } from "src/search";

const search = scout
  .index("products")
  .search("")
  .where((product, { and, or, not }) =>
    and(
      product.price.between(50, 200),
      or(product.brand.eq("Sony"), product.brand.eq("Bose")),
      not(product.tags.eq("clearance")),
    ),
  );
```

- `eq` is exact, never a partial or analysed match. Two engines fold a string first: Meilisearch ignores letter case and surrounding spaces, Typesense ignores letter case, accents and punctuation. Do not tell two ids apart on them by those alone.
- A malformed operand, such as a string for `gt`, a string instead of an array for `in`, or `null`, is refused with `configuration` by `key()` and `execute()`. Parse what comes from a URL into the field's type first.
- `between` is inclusive, and reversed bounds throw a `configuration` error as you build it.
- `in([])` matches nothing, so the core answers with an empty page, an exact total of 0 and `result.native === null` without calling the engine. `notIn([])` restricts nothing.
- An engine whose filter grammar cannot hold a tree refuses it with `unsupported-feature` rather than sending something else. The core refuses a filter by a string that holds a shift or an escape character (U+000E, U+000F or U+001B) the same way, and leaves one out of the query, so handle that code where a user types the value.

### Pass a signal to every execute

Use this whenever code outside TanStack Query calls `execute()`.

```ts
import { ScoutError } from "@priemskiyyy/scout";
import { scout } from "src/search";

export const findBrand = async (brand: string, signal: AbortSignal) => {
  try {
    const result = await scout
      .index("products")
      .search("")
      .where((product) => product.brand.eq(brand))
      .execute({ signal });

    return result.hits.map((hit) => hit.document);
  } catch (error) {
    if (error instanceof ScoutError && error.code === "aborted") {
      return [];
    }

    throw error;
  }
};
```

- `execute()` never throws synchronously. Every failure Scout detects rejects with a `ScoutError` carrying a `code`.
- On abort the promise rejects at once with `aborted`, whatever the engine is doing, and a late answer is refused.
- Whether the request also stops on the wire depends on the adapter.
- Read [errors](references/errors.md) before mapping codes or writing retry logic.

### Read the total as the engine reported it

Use this when showing a result count.

<!-- snippet: check -->

```ts no-check
import type { SearchTotal } from "@priemskiyyy/scout";

const assertNever = (value: never): never => {
  throw new Error(`Unhandled: ${JSON.stringify(value)}`);
};

export const getResultsLabel = (total: SearchTotal) => {
  if (total.accuracy === "unknown") {
    return "Many results";
  }

  if (total.accuracy === "exact") {
    return `${total.value} results`;
  }

  if (total.accuracy === "estimated") {
    return `About ${total.value} results`;
  }

  if (total.accuracy === "lower-bound") {
    return `${total.value}+ results`;
  }

  return assertNever(total.accuracy);
};
```

- `total.value` does not exist on the `"unknown"` branch, so the compiler forces the check.
- Each accuracy gets its own branch, and `assertNever` fails the build when a new one appears instead of labelling it like another.
- `"estimated"` is the engine's approximation, and `"lower-bound"` is a capped count.
- Scout never computes a total from the hits it received.

### Page with `page.next`, never with a computed page count

Use this when loading the next page or deciding whether one exists.

```ts
import type { SearchPage } from "@priemskiyyy/scout";

export const getNextPageNumber = (page: SearchPage) =>
  page.next === "unknown" ? page.current + 1 : page.next;
```

- Pages are one-based for every engine. `page.previous` is `current - 1` down to 1, then `null`.
- `page.next` is a page number, `null` when there is no next page, or `"unknown"` when the page came back full and the count cannot say more. `"unknown"` is not the end of the results.
- A page or page size of 0, a negative number or a fraction throws a `configuration` error when `.page()` is called.
- A size above an adapter's known limit, such as 250 on Typesense, is refused with `unsupported-feature` when the search runs, before anything is sent.

### Render facets and highlights from the result

Use this when a screen shows facet counts or highlighted matches.

```tsx
import type { HighlightFragment } from "@priemskiyyy/scout";
import { scout } from "src/search";

const bootSearch = scout
  .index("products")
  .search("boot")
  .facets("brand")
  .highlight("name");

type BootResult = Awaited<ReturnType<typeof bootSearch.execute>>;

type HighlightedProps = { fragment: HighlightFragment };

const Highlighted = ({ fragment }: HighlightedProps) => (
  <>
    {fragment.parts.map((part, position) =>
      part.matched ? (
        <mark key={position}>{part.text}</mark>
      ) : (
        <span key={position}>{part.text}</span>
      ),
    )}
  </>
);

type BrandFilterProps = { result: BootResult };

export const BrandFilter = ({ result }: BrandFilterProps) => (
  <ul>
    {result.facets.brand.values.map(({ value, count }) => (
      <li key={value}>
        {value} ({count})
      </li>
    ))}
  </ul>
);

type HitsProps = { result: BootResult };

export const Hits = ({ result }: HitsProps) => (
  <ul>
    {result.hits.map((hit) => (
      <li key={hit.id}>
        {hit.highlights.name.map((fragment, position) => (
          <Highlighted key={position} fragment={fragment} />
        ))}
      </li>
    ))}
  </ul>
);
```

| Field                  | What it holds                                                                                              |
| ---------------------- | ---------------------------------------------------------------------------------------------------------- |
| `facet.values`         | Value and count pairs, with values as the type the index declared; empty when the engine skipped the facet |
| `facet.exhaustive`     | `true` when complete, `false` when incomplete, `"unknown"` when the adapter cannot tell                    |
| `hit.highlights[name]` | Fragments; empty when the adapter returned nothing for the field                                           |
| `fragment.parts`       | Text parts, each `{ text, matched }`, never markup                                                         |
| `fragment.truncated`   | `true`, `false` or `"unknown"`                                                                             |

- Both components take the result as data, the `data` of `useQuery(queryOptions(bootSearch))` in a screen, and the type follows the search: drop `.facets("brand")` and `BrandFilter` no longer compiles. A requested facet or highlight is always present.
- What incomplete means is the engine's: Typesense counted a sample, and Orama counted every match but listed only some values. Fuse.js returns an unmatched text field as one part with `matched: false` instead of an empty list.
- Facet counts are scoped to the search as sent, including a filter on the same field.
- Key rows on `hit.id`, never on position.

### Pass engine parameters through `.provider()`

Use this for an engine parameter Scout does not model, on an otherwise normal search.

```ts
import { scout } from "src/search";

const search = scout
  .index("products")
  .search("boots")
  .provider({ num_typos: 0, prioritize_exact_match: true });

const queryKey = search.key();
```

- `.provider()` takes the adapter's own option type, which leaves out the keys Scout writes, such as query, filter, sort and page. A JavaScript caller that sets a key the adapter reserves is refused with `configuration`.
- Provider options are part of `key()`, so they must be plain data. An object member set to `undefined` is left out, and each of these is refused with `configuration`:
  - a function or a symbol;
  - a class instance other than a valid `Date`;
  - `NaN` or an infinite number;
  - a circular reference.
- `key()` resolves the search to build its identity, so a sort name the compiler could not check throws there, synchronously, with the same error `execute()` would reject with.

## Common Mistakes

### HIGH: Discarding the returned builder

Wrong:

```ts
import { scout } from "src/search";

const search = scout.index("products").search("boots");

search.where((product) => product.inStock.eq(true));
await search.execute();
```

Correct:

```ts
import { scout } from "src/search";

const search = scout
  .index("products")
  .search("boots")
  .where((product) => product.inStock.eq(true));

await search.execute();
```

Every method returns a new builder over a frozen state, so the first version executes without the filter. Source: docs/search-builder.md.

### HIGH: Copying results into component state

Wrong:

```tsx
import { useEffect, useState } from "react";
import { scout } from "src/search";

type ProductNamesProps = { text: string };

export const ProductNames = ({ text }: ProductNamesProps) => {
  const [names, setNames] = useState<string[]>([]);

  useEffect(() => {
    scout
      .index("products")
      .search(text)
      .execute()
      .then((result) => setNames(result.hits.map((hit) => hit.document.name)));
  }, [text]);

  return <p>{names.join(", ")}</p>;
};
```

Correct:

```tsx
import { useQuery } from "@tanstack/react-query";
import { queryOptions } from "@priemskiyyy/scout-tanstack-query";
import { ProductHits } from "src/ProductHits";
import { scout } from "src/search";

type ProductSearchProps = { text: string };

export const ProductSearch = ({ text }: ProductSearchProps) => {
  const products = scout.index("products");
  const { data } = useQuery(queryOptions(products.search(text)));

  return <ProductHits result={data} />;
};
```

The effect has no cancellation, lets a slow early answer overwrite a later one, and caches nothing. `queryOptions(search)` forwards TanStack Query's signal into `execute` and keys the cache on `search.key()`. The `@priemskiyyy/scout-tanstack-query#query-searches` skill shows the rest. Outside a UI, pass your own `signal`. Source: docs/tanstack-query.md.

### HIGH: Treating `page.next === "unknown"` as the end

Wrong:

```ts
import type { SearchPage } from "@priemskiyyy/scout";

export const getNextPageNumber = (page: SearchPage) =>
  typeof page.next === "number" ? page.next : null;
```

Correct:

```ts
import type { SearchPage } from "@priemskiyyy/scout";

export const getNextPageNumber = (page: SearchPage) =>
  page.next === "unknown" ? page.current + 1 : page.next;
```

An engine that counted enough to fill this page, but not enough to commit to the next, answers `"unknown"`, so ending the list there truncates real results. The core says `"unknown"` only after a full page, so asking for `current + 1` costs at most one empty request. Source: docs/pagination.md.

### HIGH: Filtering, sorting or counting the returned page

Wrong:

```ts
import { scout } from "src/search";

const result = await scout.index("products").search("boots").execute();

const sonyCount = result.hits.filter(
  (hit) => hit.document.brand === "Sony",
).length;
```

Correct:

```ts
import { scout } from "src/search";

const result = await scout
  .index("products")
  .search("boots")
  .facets("brand")
  .execute();

const sonyCount =
  result.facets.brand.values.find(({ value }) => value === "Sony")?.count ?? 0;
```

A page is not the result set, so counts tallied from `result.hits`, or a filter applied to the hits after they arrive, look right and are wrong. Filter and facet in the search, and when the engine refuses a feature, change the engine or the screen. Disjunctive facet counts need one extra search per facet field, filtered without that field. Source: docs/facets.md#counts-are-scoped-to-the-result-including-the-filter-on-that-field.

### HIGH: Turning highlight parts back into HTML

Wrong:

```tsx
import type { HighlightFragment } from "@priemskiyyy/scout";

type HighlightedProps = { fragment: HighlightFragment };

export const Highlighted = ({ fragment }: HighlightedProps) => (
  <span
    dangerouslySetInnerHTML={{
      __html: fragment.parts
        .map((part) => (part.matched ? `<mark>${part.text}</mark>` : part.text))
        .join(""),
    }}
  />
);
```

Correct:

```tsx
import type { HighlightFragment } from "@priemskiyyy/scout";

type HighlightedProps = { fragment: HighlightFragment };

export const Highlighted = ({ fragment }: HighlightedProps) => (
  <>
    {fragment.parts.map((part, position) =>
      part.matched ? (
        <mark key={position}>{part.text}</mark>
      ) : (
        <span key={position}>{part.text}</span>
      ),
    )}
  </>
);
```

Joining parts into markup and rendering it with `dangerouslySetInnerHTML` or `v-html` reintroduces the injection the parts exist to prevent: a document containing markup becomes markup. Source: docs/security.md#highlights-cannot-inject-markup.

### MEDIUM: Retrying every failure

Only `provider` failures can succeed on a retry. A `configuration`, `validation` or `unsupported-feature` error gives the same answer every time. An `aborted` or `disposed` search was stopped on purpose. Source: docs/tanstack-query.md#defaults-stay-yours.

## Completion

- `tsc` passes, and no search needs a cast. If one does, declare the filter field, facet, highlight, sort or profile in the index (declare-indexes).
- Every `execute()` outside TanStack Query receives a signal, and every rejection is handled by `error.code`. If one is not, add the signal and map the codes with [errors](references/errors.md).
- Totals render through the accuracy union, and infinite lists ask for `current + 1` when `page.next` is `"unknown"`. If a list stops after a full page, handle `"unknown"`.
- Highlights render as parts, and no `dangerouslySetInnerHTML` or `v-html` touches them. If one does, render each part as text.
- A refusal with `unsupported-feature` on a real engine means that engine cannot serve the feature. Check the adapter's limits rather than retrying, then drop the feature from the screen or change the engine.

## References

- Read [errors](references/errors.md) before mapping `ScoutError` codes, choosing what to retry, or deciding where a failure is thrown rather than rejected.

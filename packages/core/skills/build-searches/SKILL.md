---
name: build-searches
description: "Use when searching with Scout (@priemskiyyy/scout):
  scout.index(name).search(text) with where filters, and/or/not, conditional
  filters, sort, profile, facets, highlight, page, provider options, key() and
  execute({ signal }); reading hits, total accuracy, page.next, facets,
  highlight parts, skipped and took; browsing with an empty query; or handling
  ScoutError codes such as unsupported-feature. Not for declaring the index
  (declare-indexes) or fetching through TanStack Query
  (@priemskiyyy/scout-tanstack-query#query-searches)."
metadata:
  purpose: "Teach how to build an immutable Scout search, execute it with a signal, and read its result without discarding what the engine admitted about totals, pages, facets and highlights."
  type: core
  library: "@priemskiyyy/scout"
  library_version: "0.1.0"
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

`scout.index(name).search(text)` returns a builder, an immutable description of one search. Each method returns a new builder and nothing is sent until `execute()`. In a UI, hand the builder to TanStack Query (`@priemskiyyy/scout-tanstack-query#query-searches`) instead of calling `execute()` in an effect.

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

`scout.index("products")` returns the same frozen handle every time, so calling it in a render is fine. A fresh builder starts with the `"default"` profile, the `"relevance"` sort, no filters, facets or highlights, page 1 and a page size of 20. An empty query text browses: every document the filter allows, in the requested order.

## Core Patterns

### Reassign the builder; it never changes in place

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

A conditional filter is an ordinary `if`; repeated `where` calls combine with AND. Filter operands and provider options are copied when added, so a stored builder never changes when the caller's array does, and two builders that describe the same search produce the same `key()`. `.facets()` and `.highlight()` accumulate, de-duplicate and sort their names; `.page()` keeps what it leaves out; `.query(text)` replaces the text on a stored builder.

### Compose filters inside one callback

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

`eq` is exact, never a partial or analysed match. `between` is inclusive, and reversed bounds throw a `configuration` error as you build it. `in([])` matches nothing, so the core answers with an empty page, an exact total of 0 and `result.native === null` without calling the engine; `notIn([])` restricts nothing. An engine whose filter grammar cannot hold a tree refuses it with `unsupported-feature` rather than sending something else.

### Pass a signal to every execute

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

`execute()` never throws synchronously; every failure Scout detects rejects with a `ScoutError` carrying a `code`. On abort the promise rejects at once with `aborted`, whatever the engine is doing, and a late answer is refused. Whether the request also stops on the wire depends on the adapter. Read [errors](references/errors.md) before mapping codes or writing retry logic.

### Read the total as the engine reported it

```ts
import type { SearchTotal } from "@priemskiyyy/scout";

export const getResultsLabel = (total: SearchTotal) => {
  if (total.accuracy === "unknown") {
    return "Many results";
  }

  if (total.accuracy === "exact") {
    return `${total.value} results`;
  }

  if (total.accuracy === "lower-bound") {
    return `${total.value}+ results`;
  }

  return `About ${total.value} results`;
};
```

`total.value` does not exist on the `"unknown"` branch, so the compiler forces the check. `"estimated"` is the engine's approximation, `"lower-bound"` a capped count. Scout never computes a total from the hits it received.

### Page with `page.next`, never with a computed page count

```ts
import type { SearchPage } from "@priemskiyyy/scout";

export const getNextPageNumber = (page: SearchPage) => {
  if (typeof page.next === "number") {
    return page.next;
  }

  if (page.next === "unknown") {
    return page.current + 1;
  }

  return null;
};
```

Pages are one-based for every engine. `page.next` is a page number, `null` (no next page) or `"unknown"`: the page came back full and the count cannot say more. `"unknown"` is not the end of the results. `page.previous` is `current - 1` down to 1, then `null`. A page or page size of 0, a negative number or a fraction throws a `configuration` error when `.page()` is called; a size above an adapter's known limit (250 on Typesense) is refused with `unsupported-feature` when the search runs, before anything is sent.

### Render facets and highlights from the result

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

Both components take the result as data, the `data` of `useQuery(queryOptions(bootSearch))` in a screen, and the type follows the search: drop `.facets("brand")` and `BrandFilter` no longer compiles. A requested facet or highlight is always present: a facet the engine skipped has `values: []` and `exhaustive: "unknown"`, and a field the adapter returned nothing for is `[]` (Fuse.js returns an unmatched text field as one part with `matched: false` instead). Facet values arrive as the type the index declared. `exhaustive` is the adapter's report that the facet is complete (`true`), incomplete (`false`) or unknown (`"unknown"`), and what incomplete means is the engine's: Typesense counted a sample, Orama counted every match but listed only some values. Facet counts are scoped to the search as sent, including a filter on the same field. Highlights are `{ text, matched }` parts, never markup, and `fragment.truncated` is `true`, `false` or `"unknown"`. Key rows on `hit.id`, never on position.

### Pass engine parameters through `.provider()`

```ts
import { scout } from "src/search";

const search = scout
  .index("products")
  .search("boots")
  .provider({ num_typos: 0, prioritize_exact_match: true });

const queryKey = search.key();
```

`.provider()` takes the adapter's own option type, which leaves out the keys Scout writes (query, filter, sort, page and so on); a JavaScript caller that sets one the adapter reserves is refused with `configuration`. Provider options are part of `key()`, so they must be plain data: a function, a symbol, a class instance other than a valid `Date`, `NaN`, an infinite number or a circular reference is refused with `configuration`, and an object member set to `undefined` is left out. `key()` resolves the search to build its identity, so a sort name the compiler could not check throws there, synchronously, with the same error `execute()` would reject with.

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

Every method returns a new builder over a frozen state; the first version executes without the filter. Source: docs/search-builder.md.

### HIGH: Copying results into component state

`useEffect(() => { search.execute().then(setResults) }, [text])` has no cancellation, lets a slow early answer overwrite a later one, and caches nothing. Use `queryOptions(search)` with TanStack Query, which forwards its signal into `execute` and keys the cache on `search.key()`: see `@priemskiyyy/scout-tanstack-query#query-searches`. Outside a UI, pass your own `signal`. Source: docs/tanstack-query.md.

### HIGH: Treating `page.next === "unknown"` as the end

An engine that counted enough to fill this page but not enough to commit to the next answers `"unknown"`. Ending the list there truncates real results. Ask for `current + 1`; the core says `"unknown"` only after a full page, so the cost is at most one empty request. Source: docs/pagination.md.

### HIGH: Filtering, sorting or counting the returned page

A page is not the result set. Facet counts tallied from `result.hits`, or a filter applied to the hits after they arrive, produce numbers that look right and are wrong. Filter and facet in the search; when the engine refuses a feature, change the engine or the screen. Disjunctive facet counts need one extra search per facet field, filtered without that field. Source: docs/facets.md#counts-are-scoped-to-the-result-including-the-filter-on-that-field.

### HIGH: Turning highlight parts back into HTML

Joining parts into a string with `<mark>` tags and rendering it with `dangerouslySetInnerHTML` or `v-html` reintroduces the injection the parts exist to prevent: a document containing markup becomes markup. Render each part as text. Source: docs/security.md#highlights-cannot-inject-markup.

### MEDIUM: Retrying every failure

Only `provider` failures can succeed on a retry. `unsupported-feature`, `configuration` and `validation` give the same answer every time, and `aborted` and `disposed` were stopped on purpose. Source: docs/tanstack-query.md#defaults-stay-yours.

## Completion

- Searches compile with no casts: every filter field, facet, highlight, sort and profile name comes from the declaration.
- Every `execute()` outside TanStack Query receives a signal, and every rejection is handled by `error.code`.
- Totals render through the accuracy union, infinite lists follow `page.next` including `"unknown"`, and highlights render as parts.
- A refusal (`unsupported-feature`) on a real engine means that engine cannot serve the feature; check the adapter's limits rather than retrying.

## References

- Read [errors](references/errors.md) before mapping `ScoutError` codes, choosing what to retry, or deciding where a failure is thrown rather than rejected.

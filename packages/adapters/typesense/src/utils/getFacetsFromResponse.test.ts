import { getFacetsFromResponse } from "src/utils/getFacetsFromResponse";
import { expect, test } from "vitest";

const COUNTS = {
  field_name: "price",
  sampled: false,
  counts: [{ value: "120", count: 1 }],
};

test("each facet is keyed by its field, with its values as Typesense sent them", () => {
  expect(
    getFacetsFromResponse({ found: 1, page: 1, facet_counts: [COUNTS] }),
  ).toEqual({
    price: {
      values: [{ value: "120", count: 1 }],
      exhaustive: true,
      native: COUNTS,
    },
  });
});

test("a sampled facet is not exhaustive", () => {
  expect(
    getFacetsFromResponse({
      found: 1,
      page: 1,
      facet_counts: [{ ...COUNTS, sampled: true }],
    }).price?.exhaustive,
  ).toBe(false);
});

test("a response without facets has none", () => {
  expect(getFacetsFromResponse({ found: 1, page: 1 })).toEqual({});
});

const getValues = (length: number) =>
  Array.from({ length }, (_, value) => ({ value: String(value), count: 1 }));

test.each<
  [string, number, number | undefined, number | undefined, boolean | "unknown"]
>([
  ["shorter than the limit", 9, 9, undefined, true],
  ["as long as the limit", 10, 10, undefined, "unknown"],
  [
    "as long as the limit, from a server that counts none",
    10,
    undefined,
    undefined,
    "unknown",
  ],
  ["shorter than the values that were counted", 10, 25, undefined, false],
  ["shorter than a higher limit of the search", 10, 10, 50, true],
  ["as long as a lower limit of the search", 3, 3, 3, "unknown"],
])("a list %s", (_case, length, total, limit, exhaustive) => {
  const facet = {
    ...COUNTS,
    counts: getValues(length),
    ...(total === undefined ? {} : { stats: { total_values: total } }),
  };

  expect(
    getFacetsFromResponse({ found: 1, page: 1, facet_counts: [facet] }, limit)
      .price?.exhaustive,
  ).toBe(exhaustive);
});

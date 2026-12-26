import type { FilterExpression } from "@priemskiyyy/scout";
import { assertValuesAreIndexed } from "src/utils/assertValuesAreIndexed";
import { expect, test } from "vitest";

const LIMITS = { brand: 4 };

const getNeq = (field: string, value: string): FilterExpression => ({
  type: "comparison",
  field,
  operator: "neq",
  value,
});

test.each<FilterExpression>([
  getNeq("brand", "Apple"),
  // Three characters of two units each.
  getNeq("brand", "😀😀😀"),
  {
    type: "comparison",
    field: "brand",
    operator: "not-in",
    value: ["Acme", "Apple"],
  },
  { type: "not", expression: getNeq("brand", "Apple") },
  {
    type: "or",
    expressions: [getNeq("brand", "Acme"), getNeq("brand", "Apple")],
  },
])("a value that the index leaves out is refused: %j", (filter) => {
  expect(() => {
    assertValuesAreIndexed(filter, LIMITS);
  }).toThrow(expect.objectContaining({ code: "unsupported-feature" }));
});

test.each<FilterExpression>([
  getNeq("brand", "Acme"),
  getNeq("brand", "😀😀"),
  getNeq("category", "Shoes"),
  { type: "comparison", field: "brand", operator: "gt", value: 12_345 },
])("a value that the index keeps is not: %j", (filter) => {
  expect(() => {
    assertValuesAreIndexed(filter, LIMITS);
  }).not.toThrow();
});

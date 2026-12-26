import { ScoutError } from "@priemskiyyy/scout";
import type { FilterExpression, FilterValue } from "@priemskiyyy/scout";
import { getFilterByFromFilter } from "src/utils/getFilterByFromFilter";
import { expect, test } from "vitest";

const getEquality = (
  field: string,
  operator: "eq" | "neq",
  value: FilterValue,
): FilterExpression => ({ type: "comparison", field, operator, value });

const getSet = (
  field: string,
  operator: "in" | "not-in",
  value: readonly FilterValue[],
): FilterExpression => ({ type: "comparison", field, operator, value });

const getRange = (
  field: string,
  operator: "gt" | "gte" | "lt" | "lte",
  value: number,
): FilterExpression => ({ type: "comparison", field, operator, value });

const getBetween = (
  field: string,
  min: number,
  max: number,
): FilterExpression => ({
  type: "comparison",
  field,
  operator: "between",
  value: [min, max],
});

test("an eq filter on a string is exact and quoted, never a token match", () => {
  expect(getFilterByFromFilter(getEquality("brand", "eq", "dark red"))).toBe(
    "brand:=[`dark red`]",
  );
});

test("an eq filter on a number or a boolean is written bare", () => {
  expect(getFilterByFromFilter(getEquality("price", "eq", 120))).toBe(
    "price:=[120]",
  );
  expect(getFilterByFromFilter(getEquality("inStock", "eq", true))).toBe(
    "inStock:=[true]",
  );
});

test("a neq filter is written with the not equal operator", () => {
  expect(getFilterByFromFilter(getEquality("brand", "neq", "Nimbus"))).toBe(
    "brand:!=[`Nimbus`]",
  );
});

test("a set filter becomes a bracketed list, negated for notIn", () => {
  expect(getFilterByFromFilter(getSet("brand", "in", ["A", "B"]))).toBe(
    "brand:=[`A`,`B`]",
  );
  expect(getFilterByFromFilter(getSet("brand", "not-in", ["A", "B"]))).toBe(
    "brand:!=[`A`,`B`]",
  );
});

test("the four comparisons become their Typesense operators", () => {
  expect(getFilterByFromFilter(getRange("price", "gt", 1))).toBe("price:>1");
  expect(getFilterByFromFilter(getRange("price", "gte", 1))).toBe("price:>=1");
  expect(getFilterByFromFilter(getRange("price", "lt", 1))).toBe("price:<1");
  expect(getFilterByFromFilter(getRange("price", "lte", 1))).toBe("price:<=1");
});

test("a between filter becomes a Typesense range, twice so that a list is counted once", () => {
  expect(getFilterByFromFilter(getBetween("price", 10, 20))).toBe(
    "price:[10..20,10..20]",
  );
});

test("every group is parenthesised, so precedence survives", () => {
  expect(
    getFilterByFromFilter({
      type: "and",
      expressions: [
        getEquality("inStock", "eq", true),
        {
          type: "or",
          expressions: [
            getEquality("brand", "eq", "A"),
            getEquality("brand", "eq", "B"),
          ],
        },
      ],
    }),
  ).toBe("(inStock:=[true] && (brand:=[`A`] || brand:=[`B`]))");
});

test("a negation is pushed down to the fields, because Typesense cannot negate a group", () => {
  expect(
    getFilterByFromFilter({
      type: "not",
      expression: {
        type: "and",
        expressions: [
          getEquality("brand", "eq", "A"),
          getEquality("brand", "neq", "B"),
          getSet("tags", "in", ["C"]),
          getSet("tags", "not-in", ["D"]),
        ],
      },
    }),
  ).toBe("(brand:!=[`A`] || brand:=[`B`] || tags:!=[`C`] || tags:=[`D`])");
});

test("a doubled negation is the expression itself again", () => {
  expect(
    getFilterByFromFilter({
      type: "not",
      expression: {
        type: "not",
        expression: getEquality("brand", "eq", "A"),
      },
    }),
  ).toBe("brand:=[`A`]");
});

// `price:<=5` is no negation of `price:>5`: a list that holds 1 and 10 is in
// both, and a document without a price in neither.
test.each([
  [getRange("price", "gt", 5), "(price:!=[>5] && price:!=[>5])"],
  [getRange("price", "gte", 5), "(price:!=[>=5] && price:!=[>=5])"],
  [getRange("price", "lt", 5), "(price:!=[<5] && price:!=[<5])"],
  [getRange("price", "lte", 5), "(price:!=[<=5] && price:!=[<=5])"],
  [getBetween("price", -5, 5), "(price:!=[-5..5] && price:!=[-5..5])"],
])("a negated range excludes what the range finds", (expression, filterBy) => {
  expect(getFilterByFromFilter({ type: "not", expression })).toBe(filterBy);
});

// Up to version 28 Typesense reads a set of numbers, or both booleans, as no
// filter where every document has one of them.
test.each([
  [getSet("price", "not-in", [1, 2]), "(price:!=[1,2] && price:!=[1,2])"],
  [getSet("price", "not-in", [1]), "price:!=1"],
  [getEquality("price", "neq", 1), "price:!=1"],
  [
    getSet("inStock", "not-in", [true, false]),
    "(inStock:!=true && inStock:!=false)",
  ],
  [getEquality("inStock", "neq", true), "inStock:!=true"],
  [getSet("price", "in", [1, 2]), "price:=[1,2]"],
])(
  "numbers and booleans are excluded as older servers read them",
  (filter, filterBy) => {
    expect(getFilterByFromFilter(filter)).toBe(filterBy);
  },
);

// A backtick would end the quoted value early, and a tab divides a word where
// it does. The rest stays untouched.
const HOSTILE = "a`b\\c,d[e](f)&&g||h\"i'j é́ \u{1F600} 中文";
const HOSTILE_QUOTED = "a\tb\\c,d[e](f)&&g||h\"i'j é́ \u{1F600} 中文";

test("a hostile value is quoted with only its backticks replaced", () => {
  expect(getFilterByFromFilter(getEquality("brand", "eq", HOSTILE))).toBe(
    `brand:=[\`${HOSTILE_QUOTED}\`]`,
  );
});

test("a hostile value in a set is quoted member by member", () => {
  expect(getFilterByFromFilter(getSet("brand", "in", [HOSTILE, "b"]))).toBe(
    `brand:=[\`${HOSTILE_QUOTED}\`,\`b\`]`,
  );
});

// Typesense reads a backslash before the closing backtick as an escape, however
// many stand there, and would take what follows for more of the value.
test("a value that ends in a backslash cannot reach its closing backtick", () => {
  expect(getFilterByFromFilter(getSet("brand", "in", ["a\\", "b"]))).toBe(
    "brand:=[`a\\ `,`b`]",
  );
  expect(getFilterByFromFilter(getEquality("brand", "eq", "a\\`"))).toBe(
    "brand:=[`a\\\t`]",
  );
});

// Alone it is a parse error for Typesense, and in a set it is left out without
// one, so notIn would find the documents it was asked to hide.
test.each([
  getEquality("brand", "eq", ""),
  getEquality("brand", "neq", ""),
  getSet("brand", "in", ["", "A"]),
  getSet("brand", "not-in", ["", "A"]),
  getEquality("brand", "eq", "`"),
])(
  "an empty string is refused, because Typesense cannot filter by one",
  (filter) => {
    expect(() => getFilterByFromFilter(filter)).toThrow(
      new ScoutError({
        code: "unsupported-feature",
        message:
          "Typesense cannot filter brand by an empty string. Filter by a value that stands for one instead.",
      }),
    );
  },
);

import fc from "fast-check";
import { expect, test } from "vitest";

import type { FilterExpression } from "src/types/FilterExpression";
import { index } from "src/utils/defineIndex";
import { createMockSearchAdapter } from "src/mock/createMockSearchAdapter";
import { ProductSchema } from "src/utils/internal/testSchema.fixture";
import { matchesFilter } from "src/utils/matchesFilter";
import { Scout } from "src/utils/Scout";

// `SCOUT_SEED=7 SCOUT_RUNS=5000` plays more, and the same again.
const RUNS = Number(process.env["SCOUT_RUNS"] ?? 300);
const SEED = Number(process.env["SCOUT_SEED"] ?? Date.now() % 1_000_000_000);
const OPTIONS = { seed: SEED, numRuns: RUNS };

const products = new Scout({
  indexes: {
    products: index({
      schema: ProductSchema,
      id: (product) => product.id,
      searchable: ["name"],
      filterable: ["brand", "price", "tags"],
    }),
  },
  adapters: { products: createMockSearchAdapter().adapter },
}).index("products");

// Few values, so that two random filters often mean the same.
const word = fc.constantFrom("a", "b", "1");
const number = fc.constantFrom(0, 1, 2);
const wordField = fc.constantFrom("brand", "tags");

const comparison: fc.Arbitrary<FilterExpression> = fc.oneof(
  fc.record({
    type: fc.constant("comparison"),
    field: wordField,
    operator: fc.constantFrom("eq", "neq"),
    value: word,
  }),
  fc.record({
    type: fc.constant("comparison"),
    field: wordField,
    operator: fc.constantFrom("in", "not-in"),
    value: fc.array(word, { maxLength: 3 }),
  }),
  fc.record({
    type: fc.constant("comparison"),
    field: fc.constant("price"),
    operator: fc.constantFrom("gt", "gte", "lt", "lte"),
    value: number,
  }),
);

const { filter } = fc.letrec<{ filter: FilterExpression }>((tie) => ({
  filter: fc.oneof(
    { maxDepth: 3, withCrossShrink: true },
    comparison,
    fc.record({ type: fc.constant("not"), expression: tie("filter") }),
    fc.record({
      type: fc.constantFrom("and", "or"),
      expressions: fc.array(tie("filter"), { maxLength: 3 }),
    }),
  ),
}));

// Every document that these filters can tell apart.
const WORDS = [undefined, "a", "b", "1", "c"];
const LISTS = [undefined, [], ["a"], ["b"], ["1"], ["a", "b"], ["b", "1"]];

const DOCUMENTS = WORDS.flatMap((brand) =>
  LISTS.flatMap((tags) =>
    [undefined, -1, 0, 1, 2, 3].map((price) =>
      Object.fromEntries(
        Object.entries({ brand, tags, price }).filter(
          ([, value]) => value !== undefined,
        ),
      ),
    ),
  ),
);

const getMeaning = (expression: FilterExpression) =>
  DOCUMENTS.map((document) => matchesFilter(expression, document)).join();

const getKey = (expression: FilterExpression) =>
  JSON.stringify(
    products
      .search("")
      .where(() => expression)
      .key(),
  );

// The filter as the adapter gets it, and what the core answers without one.
const getSentMeaning = async (expression: FilterExpression) => {
  const mock = createMockSearchAdapter();

  const scout = new Scout({
    indexes: {
      products: index({
        schema: ProductSchema,
        id: (product) => product.id,
        searchable: ["name"],
        filterable: ["brand", "price", "tags"],
      }),
    },
    adapters: { products: mock.adapter },
  });

  await scout
    .index("products")
    .search("")
    .where(() => expression)
    .execute();

  const [sent] = mock.requests;

  if (sent === undefined) {
    return DOCUMENTS.map(() => false).join();
  }

  return DOCUMENTS.map((document) =>
    matchesFilter(sent.request.filter, document),
  ).join();
};

// Another way to write the same filter, by the table in docs/filters.md.
const rewrite = (expression: FilterExpression): FilterExpression => {
  if (expression.type === "not") {
    return { type: "not", expression: rewrite(expression.expression) };
  }

  if (expression.type === "and" || expression.type === "or") {
    const { type } = expression;
    const [head, ...tail] = expression.expressions.map(rewrite);

    return {
      type,
      expressions: [
        ...(head === undefined ? [] : [head]),
        // Its other members one group deeper, and with none the constant that
        // changes nothing.
        { type, expressions: tail },
      ],
    };
  }

  if (expression.operator === "in" || expression.operator === "not-in") {
    return {
      ...expression,
      value: [...expression.value, ...expression.value].reverse(),
    };
  }

  return { type: "and", expressions: [expression] };
};

test(`the adapter gets a filter that means what was written (seed ${SEED})`, async () => {
  await fc.assert(
    fc.asyncProperty(filter, async (expression) => {
      expect(await getSentMeaning(expression)).toBe(getMeaning(expression));
    }),
    OPTIONS,
  );
});

test(`two ways to write one filter have one identity (seed ${SEED})`, () => {
  fc.assert(
    fc.property(filter, (expression) => {
      expect(getKey(rewrite(expression))).toBe(getKey(expression));
    }),
    OPTIONS,
  );
});

test(`two filters with one identity mean the same (seed ${SEED})`, () => {
  fc.assert(
    fc.property(fc.array(filter, { minLength: 30, maxLength: 30 }), (many) => {
      const meanings = new Map<string, string>();

      for (const expression of many) {
        const key = getKey(expression);
        const meaning = getMeaning(expression);

        expect(meanings.get(key) ?? meaning).toBe(meaning);
        meanings.set(key, meaning);
      }
    }),
    { ...OPTIONS, numRuns: Math.ceil(RUNS / 10) },
  );
});

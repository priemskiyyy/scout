import type { FilterExpression } from "@priemskiyyy/scout";
import fc from "fast-check";

import type { OracleField } from "src/types/OracleField";
import { NUMBERS } from "src/utils/oracleValues";

const comparisonsOf = (
  field: OracleField,
  strings: readonly string[],
): fc.Arbitrary<FilterExpression> => {
  if (field === "flag" || field === "flags") {
    return fc.record({
      type: fc.constant("comparison"),
      field: fc.constant(field),
      operator: fc.constantFrom("eq", "neq"),
      value: fc.boolean(),
    });
  }

  const value =
    field === "num" || field === "nums"
      ? fc.constantFrom<(string | number)[]>(...NUMBERS)
      : fc.constantFrom<(string | number)[]>(...strings);

  const sets: fc.Arbitrary<FilterExpression> = fc.record({
    type: fc.constant("comparison"),
    field: fc.constant(field),
    operator: fc.constantFrom("in", "not-in"),
    value: fc.array(value, { minLength: 1, maxLength: 3 }),
  });

  const equalities: fc.Arbitrary<FilterExpression> = fc.record({
    type: fc.constant("comparison"),
    field: fc.constant(field),
    operator: fc.constantFrom("eq", "neq"),
    value,
  });

  if (field === "str" || field === "strs") {
    return fc.oneof(equalities, sets);
  }

  const number = fc.constantFrom(...NUMBERS);

  return fc.oneof(
    equalities,
    sets,
    fc.record({
      type: fc.constant("comparison"),
      field: fc.constant(field),
      operator: fc.constantFrom("gt", "gte", "lt", "lte"),
      value: number,
    }),
    fc.tuple(number, number).map(([left, right]): FilterExpression => ({
      type: "comparison",
      field,
      operator: "between",
      value: [Math.min(left, right), Math.max(left, right)],
    })),
  );
};

/** Any tree over the fields, up to three groups deep. */
export const getFilterArbitrary = (
  fields: readonly OracleField[],
  strings: readonly string[],
): fc.Arbitrary<FilterExpression> => {
  const { filter } = fc.letrec<{ filter: FilterExpression }>((tie) => {
    const members = fc.array(tie("filter"), { minLength: 1, maxLength: 3 });

    return {
      filter: fc.oneof(
        { maxDepth: 3, withCrossShrink: true },
        fc.oneof(...fields.map((field) => comparisonsOf(field, strings))),
        fc.record({
          type: fc.constant("not"),
          expression: tie("filter"),
        }),
        fc.record({ type: fc.constant("and"), expressions: members }),
        fc.record({ type: fc.constant("or"), expressions: members }),
      ),
    };
  });

  return filter;
};

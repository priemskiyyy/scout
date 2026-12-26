import type { FilterExpression } from "@priemskiyyy/scout";

import { assertUnreachable } from "src/utils/assertUnreachable";
import { getQuotedValue } from "src/utils/getQuotedValue";

// Typesense keeps a plain letter or digit in every locale. Of anything else
// only the collection's `symbols_to_index` and the field's `locale` can tell.
const KEPT = /[a-z0-9]/i;

const getUncertainValues = (
  expression: FilterExpression,
): readonly { readonly field: string; readonly value: string }[] => {
  if (expression.type === "not") {
    return getUncertainValues(expression.expression);
  }

  if (expression.type === "and" || expression.type === "or") {
    return expression.expressions.flatMap(getUncertainValues);
  }

  if (expression.type === "comparison") {
    const { field } = expression;

    return [expression.value].flat().flatMap((value) => {
      if (typeof value !== "string" || KEPT.test(value)) {
        return [];
      }

      return [{ field, value }];
    });
  }

  return assertUnreachable(expression);
};

/**
 * One `filter_by` for each field that is compared with a value of which
 * Typesense may keep nothing, such as `---`. It finds every document when all
 * of these values are kept, and is refused or finds none when one is not.
 *
 * Inside of an `&&` Typesense drops such a comparison without an error, so a
 * `notIn` would show everything it was asked to hide. A scoped key puts an
 * `&&` around every filter, so an error alone is no answer either.
 *
 * @example
 * ```ts
 * getProbesFromFilter({ type: "comparison", field: "brand", operator: "neq", value: "---" });
 * // [{ field: "brand", filterBy: "(brand:=[`---`] || brand:!=[`---`])" }]
 * ```
 */
export const getProbesFromFilter = (
  expression: FilterExpression,
): readonly { readonly field: string; readonly filterBy: string }[] => {
  const values = new Map<string, Set<string>>();

  for (const { field, value } of getUncertainValues(expression)) {
    const known = values.get(field) ?? new Set<string>();

    known.add(getQuotedValue(field, value));
    values.set(field, known);
  }

  return [...values].map(([field, known]) => {
    const list = `[${[...known].join(",")}]`;

    return { field, filterBy: `(${field}:=${list} || ${field}:!=${list})` };
  });
};

import type { FilterExpression } from "@priemskiyyy/scout";

import type { TypesenseProbe } from "src/types/TypesenseProbe";
import { assertUnreachable } from "src/utils/assertUnreachable";
import { getQuotedValue } from "src/utils/getQuotedValue";

// Typesense keeps a plain letter or digit in every locale. Of anything else
// only the collection's `symbols_to_index` and the field's `locale` can tell.
// A field in Chinese ends the value at U+0000, so it counts only in front.
const KEPT = /^[^\0]*[a-z0-9]/i;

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
 * Two filters for each field that is compared with a value of which Typesense
 * may keep nothing, such as `---`. Both are refused or find nothing when one of
 * the values is not kept. When all are, `everything` finds every document, for
 * which Typesense has to collect them all. `equal` is far cheaper and settles it
 * as soon as it finds one, but a value that no document has finds none either.
 *
 * Inside of an `&&` Typesense drops such a comparison without an error, so a
 * `notIn` would show everything it was asked to hide. A scoped key puts an
 * `&&` around every filter, so an error alone is no answer either.
 *
 * @example
 * ```ts
 * getProbesFromFilter({ type: "comparison", field: "brand", operator: "neq", value: "---" });
 * // [{ field: "brand", equal: "brand:=[`---`]", everything: "(brand:=[`---`] || brand:!=[`---`])" }]
 * ```
 */
export const getProbesFromFilter = (
  expression: FilterExpression,
): readonly TypesenseProbe[] => {
  const values = new Map<string, Set<string>>();

  for (const { field, value } of getUncertainValues(expression)) {
    const known = values.get(field) ?? new Set<string>();

    known.add(getQuotedValue(field, value));
    values.set(field, known);
  }

  return [...values].map(([field, known]) => {
    const list = `[${[...known].join(",")}]`;
    const equal = `${field}:=${list}`;

    return { field, equal, everything: `(${equal} || ${field}:!=${list})` };
  });
};

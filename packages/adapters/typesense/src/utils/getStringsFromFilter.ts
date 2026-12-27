import type { FilterExpression } from "@priemskiyyy/scout";
import { assertUnreachable } from "src/utils/assertUnreachable";

/** Every string that a filter compares a field with, in its order. */
export const getStringsFromFilter = (
  expression: FilterExpression,
): readonly { readonly field: string; readonly value: string }[] => {
  if (expression.type === "not") {
    return getStringsFromFilter(expression.expression);
  }

  if (expression.type === "and" || expression.type === "or") {
    return expression.expressions.flatMap(getStringsFromFilter);
  }

  if (expression.type === "comparison") {
    const { field } = expression;

    return [expression.value]
      .flat()
      .flatMap((value) =>
        typeof value === "string" ? [{ field, value }] : [],
      );
  }

  return assertUnreachable(expression);
};

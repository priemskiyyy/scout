import { ScoutError } from "@priemskiyyy/scout";
import type { FilterExpression } from "@priemskiyyy/scout";
import { assertUnreachable } from "src/utils/assertUnreachable";

/**
 * Refuses a filter by a string that the index leaves out for its length.
 * `ignore_above` counts UTF-16 units, as JavaScript does. No document is found
 * by such a value, so a `neq` would show the one that it should hide.
 *
 * @example
 * ```ts
 * assertValuesAreIndexed(filter, { brand: 256 });
 * ```
 */
export const assertValuesAreIndexed = (
  expression: FilterExpression,
  ignoreAbove: Readonly<Record<string, number>>,
): void => {
  if (expression.type === "not") {
    assertValuesAreIndexed(expression.expression, ignoreAbove);

    return;
  }

  if (expression.type === "and" || expression.type === "or") {
    for (const member of expression.expressions) {
      assertValuesAreIndexed(member, ignoreAbove);
    }

    return;
  }

  if (expression.type === "comparison") {
    const { field } = expression;

    if (!Object.hasOwn(ignoreAbove, field)) {
      return;
    }

    const limit = ignoreAbove[field] ?? Infinity;

    const isLeftOut = [expression.value]
      .flat()
      .some((value) => typeof value === "string" && value.length > limit);

    if (isLeftOut) {
      throw new ScoutError({
        code: "unsupported-feature",
        message: `The index leaves out a value of ${field} over ${limit} characters, its ignore_above, and a value that it is filtered by is longer.`,
      });
    }

    return;
  }

  assertUnreachable(expression);
};

import type { FilterExpression } from "src/types/FilterExpression";
import { assertUnreachable } from "src/utils/internal/assertUnreachable";
import { SWITCH_CHARACTERS } from "src/utils/internal/switchCharacters";
import { ScoutError } from "src/utils/ScoutError";

const isText = (value: unknown) =>
  typeof value !== "string" ||
  !SWITCH_CHARACTERS.some((character) => value.includes(character));

/**
 * A query can lose such a character, and a filter cannot: it would compare
 * with another value than the one it was given.
 */
export const assertFilterHoldsText = (expression: FilterExpression) => {
  if (expression.type === "comparison") {
    if ([expression.value].flat().every(isText)) {
      return;
    }

    throw new ScoutError({
      code: "unsupported-feature",
      message: `The ${expression.operator} filter on ${expression.field} compares with a value that holds a shift or an escape character (U+000E, U+000F or U+001B).`,
    });
  }

  if (expression.type === "not") {
    assertFilterHoldsText(expression.expression);

    return;
  }

  if (expression.type === "and" || expression.type === "or") {
    expression.expressions.forEach(assertFilterHoldsText);

    return;
  }

  assertUnreachable(expression);
};

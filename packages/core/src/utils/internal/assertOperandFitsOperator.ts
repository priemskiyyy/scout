import type { FilterComparison } from "src/types/FilterComparison";
import { ScoutError } from "src/utils/ScoutError";

const isFilterValue = (value: unknown) =>
  ["string", "number", "boolean"].includes(typeof value);

const isNumber = (value: unknown) => typeof value === "number";

const getExpected = ({
  operator,
}: FilterComparison): {
  readonly what: string;
  readonly isValid: (value: unknown) => boolean;
} => {
  if (operator === "in" || operator === "not-in") {
    return {
      what: "an array of strings, numbers or booleans",
      // Array.from visits holes too, which are no values.
      isValid: (value) =>
        Array.isArray(value) && Array.from(value).every(isFilterValue),
    };
  }

  if (operator === "eq" || operator === "neq") {
    return { what: "a string, a number or a boolean", isValid: isFilterValue };
  }

  if (operator === "between") {
    return {
      what: "an array of two numbers",
      isValid: (value) =>
        Array.isArray(value) && value.length === 2 && value.every(isNumber),
    };
  }

  return { what: "a number", isValid: isNumber };
};

/**
 * The types already say it, and a caller in JavaScript or a filter built from
 * a URL can still hold anything. An adapter writes its operands into the
 * engine's own language without checking them, so this is the place where a
 * string for a range stops.
 */
export const assertOperandFitsOperator = (comparison: FilterComparison) => {
  const { what, isValid } = getExpected(comparison);

  if (isValid(comparison.value)) {
    return;
  }

  throw new ScoutError({
    code: "configuration",
    message: `The ${comparison.operator} filter on ${comparison.field} compares with ${what}, and was given something else.`,
  });
};

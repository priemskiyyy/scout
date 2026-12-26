import { ScoutError } from "@priemskiyyy/scout";
import type {
  FilterComparison,
  FilterExpression,
  FilterValue,
} from "@priemskiyyy/scout";

import { assertUnreachable } from "src/utils/assertUnreachable";
import { MAX_COMPARED_BYTES } from "src/utils/constants/limits";
import { getComparedByteLength } from "src/utils/getComparedByteLength";
import { FIELD_PATTERN, RANGE_SYMBOLS } from "src/utils/constants/filters";

// Meilisearch reads a double quoted string with backslash escapes. The
// backslashes go first, or the one added for a quote would be doubled.
const getValue = (field: string, value: FilterValue): string => {
  // It parses, and compares with nothing: neq would find what it should hide.
  if (value === "") {
    throw new ScoutError({
      code: "unsupported-feature",
      message: `Meilisearch cannot filter ${field} by an empty string. Filter by a value that stands for one instead.`,
    });
  }

  // It is cut in the index and not in the filter: eq would find nothing, and
  // neq the document it should hide.
  if (
    typeof value === "string" &&
    getComparedByteLength(value) > MAX_COMPARED_BYTES
  ) {
    throw new ScoutError({
      code: "unsupported-feature",
      message: `Meilisearch compares no more than ${MAX_COMPARED_BYTES} bytes of a string, and a value that ${field} is filtered by is longer.`,
    });
  }

  if (typeof value === "string") {
    return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
  }

  return String(value);
};

const getComparison = (comparison: FilterComparison): string => {
  const { field } = comparison;

  if (!FIELD_PATTERN.test(field)) {
    throw new ScoutError({
      code: "configuration",
      message:
        `Meilisearch cannot filter on ${JSON.stringify(field)}: an attribute ` +
        `is letters, digits, underscores, dots and dashes.`,
    });
  }

  if (comparison.operator === "eq") {
    return `${field} = ${getValue(field, comparison.value)}`;
  }

  if (comparison.operator === "neq") {
    return `${field} != ${getValue(field, comparison.value)}`;
  }

  if (comparison.operator === "in") {
    return `${field} IN [${comparison.value.map((value) => getValue(field, value)).join(", ")}]`;
  }

  if (comparison.operator === "not-in") {
    return `${field} NOT IN [${comparison.value.map((value) => getValue(field, value)).join(", ")}]`;
  }

  if (comparison.operator === "between") {
    const [min, max] = comparison.value;

    return `${field} ${min} TO ${max}`;
  }

  if (
    comparison.operator === "gt" ||
    comparison.operator === "gte" ||
    comparison.operator === "lt" ||
    comparison.operator === "lte"
  ) {
    return `${field} ${RANGE_SYMBOLS[comparison.operator]} ${comparison.value}`;
  }

  return assertUnreachable(comparison.operator);
};

/**
 * One Meilisearch filter string for a normalised filter. Every member of a
 * group is parenthesised, so precedence is the tree's and never the parser's.
 *
 * @example
 * ```ts
 * getFilterFromFilter({ type: "comparison", field: "brand", operator: "eq", value: "Acme" });
 * // 'brand = "Acme"'
 * ```
 */
export const getFilterFromFilter = (expression: FilterExpression): string => {
  if (expression.type === "comparison") {
    return getComparison(expression);
  }

  if (expression.type === "not") {
    return `NOT (${getFilterFromFilter(expression.expression)})`;
  }

  if (expression.type === "and") {
    return expression.expressions
      .map((member) => `(${getFilterFromFilter(member)})`)
      .join(" AND ");
  }

  if (expression.type === "or") {
    return expression.expressions
      .map((member) => `(${getFilterFromFilter(member)})`)
      .join(" OR ");
  }

  return assertUnreachable(expression);
};

import type {
  FilterComparison,
  FilterExpression,
  FilterValue,
} from "@priemskiyyy/scout";
import { assertUnreachable } from "src/utils/assertUnreachable";
import { FILTER_JOINERS } from "src/utils/constants/filters";
import { getQuotedValue } from "src/utils/getQuotedValue";

const getValue = (field: string, value: FilterValue): string => {
  if (typeof value === "string") {
    return getQuotedValue(field, value);
  }

  return String(value);
};

type Sense = "finds" | "excludes";

const OPPOSITE: Readonly<Record<Sense, Sense>> = {
  finds: "excludes",
  excludes: "finds",
};

const getSet = (field: string, values: readonly FilterValue[]) =>
  `[${values.map((value) => getValue(field, value)).join(",")}]`;

// Up to version 28, Typesense takes a set or a range of numbers that excludes
// every document for no filter, and finds them all. Twice, it does not.
const getExclusionOfNumbers = (field: string, set: string) =>
  `(${field}:!=${set} && ${field}:!=${set})`;

const getExclusion = (
  field: string,
  values: readonly FilterValue[],
): string => {
  if (values.some((value) => typeof value === "string")) {
    return `${field}:!=${getSet(field, values)}`;
  }

  // The same versions fail on both booleans too, also when written twice.
  if (values.length === 1 || typeof values[0] === "boolean") {
    const terms = values.map((value) => `${field}:!=${String(value)}`);

    return terms.length === 1 ? terms.join("") : `(${terms.join(" && ")})`;
  }

  return getExclusionOfNumbers(field, getSet(field, values));
};

// `:=` is exact. `:` matches a token inside the value, so "red" would also
// find "dark red" and look right while being wrong. One value is a set too: a
// field in Japanese divides `한국½` alone in another way than in a set or in the
// document, and would not find it.
const getEqualityTerm = (
  field: string,
  values: readonly FilterValue[],
  sense: Sense,
): string => {
  if (sense === "excludes") {
    return getExclusion(field, values);
  }

  return `${field}:=${getSet(field, values)}`;
};

// The opposite range would be no negation. A list that holds 1 and 10 has a
// value on both sides of 5, and a document without the field on neither.
const getRangeTerm = (field: string, range: string, sense: Sense): string => {
  if (sense === "excludes") {
    return getExclusionOfNumbers(field, `[${range}]`);
  }

  return `${field}:${range}`;
};

const getComparison = (comparison: FilterComparison, sense: Sense): string => {
  const { field } = comparison;

  if (comparison.operator === "eq") {
    return getEqualityTerm(field, [comparison.value], sense);
  }

  if (comparison.operator === "neq") {
    return getEqualityTerm(field, [comparison.value], OPPOSITE[sense]);
  }

  if (comparison.operator === "in") {
    return getEqualityTerm(field, comparison.value, sense);
  }

  if (comparison.operator === "not-in") {
    return getEqualityTerm(field, comparison.value, OPPOSITE[sense]);
  }

  if (comparison.operator === "gt") {
    return getRangeTerm(field, `>${comparison.value}`, sense);
  }

  if (comparison.operator === "gte") {
    return getRangeTerm(field, `>=${comparison.value}`, sense);
  }

  if (comparison.operator === "lt") {
    return getRangeTerm(field, `<${comparison.value}`, sense);
  }

  if (comparison.operator === "lte") {
    return getRangeTerm(field, `<=${comparison.value}`, sense);
  }

  if (comparison.operator === "between") {
    const [min, max] = comparison.value;

    if (sense === "excludes") {
      return getRangeTerm(field, `${min}..${max}`, sense);
    }

    // Written once, Typesense finds the right documents and counts one again
    // for each value of its list inside of the range, so `found` is too high.
    return getRangeTerm(field, `[${min}..${max},${min}..${max}]`, sense);
  }

  return assertUnreachable(comparison.operator);
};

// Typesense negates a field and never a group, so a negation is pushed down
// to the leaves by De Morgan, which leaves the meaning unchanged.
const NEGATED_JOINERS = { and: FILTER_JOINERS.or, or: FILTER_JOINERS.and };

const getGroup = (
  expression: Extract<FilterExpression, { readonly type: "and" | "or" }>,
  sense: Sense,
): string => {
  const members = expression.expressions.map((member) =>
    getTerm(member, sense),
  );

  if (sense === "excludes") {
    return `(${members.join(NEGATED_JOINERS[expression.type])})`;
  }

  return `(${members.join(FILTER_JOINERS[expression.type])})`;
};

const getTerm = (expression: FilterExpression, sense: Sense): string => {
  if (expression.type === "comparison") {
    return getComparison(expression, sense);
  }

  if (expression.type === "not") {
    return getTerm(expression.expression, OPPOSITE[sense]);
  }

  if (expression.type === "and" || expression.type === "or") {
    return getGroup(expression, sense);
  }

  return assertUnreachable(expression);
};

/**
 * One `filter_by` string for a normalised filter. Every group is
 * parenthesised, so precedence is the tree's and never the parser's.
 *
 * @example
 * ```ts
 * getFilterByFromFilter({ type: "comparison", field: "brand", operator: "eq", value: "Acme" });
 * // "brand:=[`Acme`]"
 * ```
 */
export const getFilterByFromFilter = (expression: FilterExpression): string =>
  getTerm(expression, "finds");

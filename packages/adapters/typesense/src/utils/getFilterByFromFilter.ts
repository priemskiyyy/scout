import { ScoutError } from "@priemskiyyy/scout";
import type {
  FilterComparison,
  FilterExpression,
  FilterValue,
} from "@priemskiyyy/scout";

import { assertUnreachable } from "src/utils/assertUnreachable";
import { FILTER_JOINERS } from "src/utils/constants/filters";

// Typesense reads a backtick quoted value literally: a comma, a bracket, `&&`,
// `||` and any Unicode are inert inside one. A backtick would end it, and
// Typesense drops that character from every value it compares, so it is left
// out. A backslash right before the closing backtick would keep the value open,
// and what follows would be read as a filter, so a space goes between them. It
// is not part of any token.
const getQuoted = (field: string, value: string): string => {
  const inert = value.replaceAll("`", "");

  // Alone it does not parse, and in a set Typesense leaves it out in silence.
  if (inert === "") {
    throw new ScoutError({
      code: "unsupported-feature",
      message: `Typesense cannot filter ${field} by an empty string. Filter by a value that stands for one instead.`,
    });
  }

  if (inert.endsWith("\\")) {
    return `\`${inert} \``;
  }

  return `\`${inert}\``;
};

const getValue = (field: string, value: FilterValue): string => {
  if (typeof value === "string") {
    return getQuoted(field, value);
  }

  return String(value);
};

type Sense = "finds" | "excludes";

// `:=` is exact. `:` matches a token inside the value, so "red" would also
// find "dark red" and look right while being wrong.
const EQUALITY: Readonly<Record<Sense, string>> = {
  finds: ":=",
  excludes: ":!=",
};

const OPPOSITE: Readonly<Record<Sense, Sense>> = {
  finds: "excludes",
  excludes: "finds",
};

const getSetTerm = (field: string, values: readonly FilterValue[]) =>
  `[${values.map((value) => getValue(field, value)).join(",")}]`;

// The opposite range would be no negation. A list that holds 1 and 10 has a
// value on both sides of 5, and a document without the field on neither.
const getRangeTerm = (field: string, range: string, sense: Sense): string => {
  if (sense === "excludes") {
    return `${field}${EQUALITY.excludes}[${range}]`;
  }

  return `${field}:${range}`;
};

const getComparison = (comparison: FilterComparison, sense: Sense): string => {
  const { field } = comparison;

  if (comparison.operator === "eq") {
    return `${field}${EQUALITY[sense]}${getValue(field, comparison.value)}`;
  }

  if (comparison.operator === "neq") {
    return `${field}${EQUALITY[OPPOSITE[sense]]}${getValue(field, comparison.value)}`;
  }

  if (comparison.operator === "in") {
    return `${field}${EQUALITY[sense]}${getSetTerm(field, comparison.value)}`;
  }

  if (comparison.operator === "not-in") {
    return `${field}${EQUALITY[OPPOSITE[sense]]}${getSetTerm(field, comparison.value)}`;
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
 * // "brand:=`Acme`"
 * ```
 */
export const getFilterByFromFilter = (expression: FilterExpression): string =>
  getTerm(expression, "finds");

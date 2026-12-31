import type { FilterExpression, FilterValue } from "@priemskiyyy/scout";
import type { OracleDocument } from "src/types/OracleDocument";

type Fold = {
  text: (text: string) => string;
  number: (number: number) => number;
};

const foldValue = (value: FilterValue, fold: Fold): FilterValue => {
  if (typeof value === "string") {
    return fold.text(value);
  }

  if (typeof value === "number") {
    return fold.number(value);
  }

  return value;
};

/** The same filter, with every value as the engine sees it. */
export const foldFilter = (
  filter: FilterExpression,
  fold: Fold,
): FilterExpression => {
  if (filter.type === "not") {
    return { ...filter, expression: foldFilter(filter.expression, fold) };
  }

  if (filter.type === "and" || filter.type === "or") {
    return {
      ...filter,
      expressions: filter.expressions.map((member) => foldFilter(member, fold)),
    };
  }

  if (filter.operator === "eq" || filter.operator === "neq") {
    return { ...filter, value: foldValue(filter.value, fold) };
  }

  if (filter.operator === "in" || filter.operator === "not-in") {
    return {
      ...filter,
      value: filter.value.map((value) => foldValue(value, fold)),
    };
  }

  if (filter.operator === "between") {
    const [min, max] = filter.value;

    return { ...filter, value: [fold.number(min), fold.number(max)] };
  }

  if (
    filter.operator === "gt" ||
    filter.operator === "gte" ||
    filter.operator === "lt" ||
    filter.operator === "lte"
  ) {
    return { ...filter, value: fold.number(filter.value) };
  }

  return filter;
};

/** The same document, with every value as the engine sees it. */
export const foldDocument = (
  document: OracleDocument,
  fold: Fold,
): OracleDocument => {
  const folded = { ...document };

  if (folded.str !== undefined) {
    folded.str = fold.text(folded.str);
  }

  if (folded.strs !== undefined) {
    folded.strs = folded.strs.map(fold.text);
  }

  if (folded.num !== undefined) {
    folded.num = fold.number(folded.num);
  }

  if (folded.nums !== undefined) {
    folded.nums = folded.nums.map(fold.number);
  }

  return folded;
};

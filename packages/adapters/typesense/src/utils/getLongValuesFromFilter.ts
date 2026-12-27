import type { FilterExpression } from "@priemskiyyy/scout";
import type { TypesenseLongValues } from "src/types/TypesenseLongValues";
import { MAX_COMPARED_BYTES } from "src/utils/constants/limits";
import { getComparedByteLength } from "src/utils/getComparedByteLength";
import { getStringsFromFilter } from "src/utils/getStringsFromFilter";

// Only a space and a line break end a word in every collection. Whether a dash
// or a change of the script does is up to its settings, so none is assumed. A
// word in the document can be longer, so one that just fits counts too.
const hasLongWord = (value: string) =>
  value
    .split(/[ \n]/)
    .some((word) => getComparedByteLength(word) >= MAX_COMPARED_BYTES);

/**
 * The values of which Typesense may compare only a beginning, by field. Two
 * long addresses, or two sentences in Japanese on a field without a `locale`,
 * are equal to it when they begin alike.
 */
export const getLongValuesFromFilter = (
  expression: FilterExpression,
): readonly TypesenseLongValues[] => {
  const values = new Map<string, Set<string>>();

  for (const { field, value } of getStringsFromFilter(expression)) {
    if (hasLongWord(value)) {
      values.set(field, new Set([...(values.get(field) ?? []), value]));
    }
  }

  return [...values].map(([field, known]) => ({ field, values: [...known] }));
};

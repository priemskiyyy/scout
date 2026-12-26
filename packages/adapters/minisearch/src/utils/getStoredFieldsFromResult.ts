import type { MiniSearchResult } from "src/types/MiniSearchResult";
import { RESULT_METADATA } from "src/utils/constants/results";

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null;

// The structural type asks for `search` alone, so a wrapper of an application
// may come without this method of MiniSearch.
const getFieldsOfInstance = (index: object, id: unknown) => {
  if (
    !("getStoredFields" in index) ||
    typeof index.getStoredFields !== "function"
  ) {
    return undefined;
  }

  const fields: unknown = index.getStoredFields(id);

  if (!isRecord(fields)) {
    return undefined;
  }

  // A stored field `id` replaces the result's own, and can then be the key of
  // another document.
  if (Object.hasOwn(fields, "id") && fields["id"] !== id) {
    return undefined;
  }

  return fields;
};

/**
 * What the instance stored for one result, without the metadata of the search.
 * MiniSearch writes stored fields over its own keys, so a result alone cannot
 * say whose `score` it holds, and the instance is asked for those.
 *
 * @example
 * ```ts
 * getStoredFieldsFromResult(index, result); // { title: "Running shoe", score: 9 }
 * ```
 */
export const getStoredFieldsFromResult = (
  index: object,
  result: MiniSearchResult,
): Readonly<Record<string, unknown>> => {
  const stored: Record<string, unknown> = Object.fromEntries(
    Object.entries(result).filter(([key]) => !RESULT_METADATA.includes(key)),
  );

  const fields = getFieldsOfInstance(index, result.id);

  for (const key of RESULT_METADATA) {
    if (key !== "id" && fields !== undefined && Object.hasOwn(fields, key)) {
      stored[key] = fields[key];
    }
  }

  return stored;
};

import { ScoutError } from "@priemskiyyy/scout";
import type { TypesenseLongValues } from "src/types/TypesenseLongValues";
import type { TypesenseSearchParameters } from "src/types/TypesenseSearchParameters";
import type { TypesenseSearchResponse } from "src/types/TypesenseSearchResponse";
import { MAX_COMPARED_BYTES, MAX_PAGE_SIZE } from "src/utils/constants/limits";
import { getQuotedValue } from "src/utils/getQuotedValue";

// Only the field was asked for, so every string in the document belongs to it,
// however deep a nested field lies.
const getStrings = (value: unknown): readonly string[] => {
  if (typeof value === "string") {
    return [value];
  }

  if (typeof value === "object" && value !== null) {
    return Object.values(value).flatMap(getStrings);
  }

  return [];
};

/**
 * Refuses the search when Typesense finds a document by a long value that does
 * not hold it. Most often it finds the right ones only, and then a filter by a
 * long address works. The case never counts, as for every other value.
 */
export const assertLongValuesAreExact = async (
  { field, values }: TypesenseLongValues,
  search: (
    parameters: TypesenseSearchParameters,
  ) => Promise<TypesenseSearchResponse>,
) => {
  const known = new Set(values.map((value) => value.toLowerCase()));
  const list = values.map((value) => getQuotedValue(field, value)).join(",");

  const { found, hits, search_cutoff } = await search({
    filter_by: `${field}:=[${list}]`,
    include_fields: field,
    per_page: MAX_PAGE_SIZE,
  });

  const exact = (hits ?? []).filter(({ document }) =>
    getStrings(document).some((value) => known.has(value.toLowerCase())),
  );

  if (exact.length === found && search_cutoff !== true) {
    return;
  }

  throw new ScoutError({
    code: "unsupported-feature",
    message: `Typesense compares ${MAX_COMPARED_BYTES} bytes of a word, and a value that ${field} is filtered by has a longer one. By it Typesense finds documents with another value too, or more than the ${MAX_PAGE_SIZE} that can be checked. Filter by a shorter value, such as an id or a hash in a field of its own.`,
  });
};

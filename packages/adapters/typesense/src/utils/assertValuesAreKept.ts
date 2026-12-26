import { ScoutError } from "@priemskiyyy/scout";

import type { TypesenseSearchParameters } from "src/types/TypesenseSearchParameters";
import type { TypesenseSearchResponse } from "src/types/TypesenseSearchResponse";

const isRefusedAsEmpty = (error: unknown) =>
  error instanceof Error && error.message.includes("cannot be empty");

/**
 * Refuses the search when Typesense keeps nothing of a value it compares one
 * field with. See `getProbesFromFilter` for what a probe finds.
 */
export const assertValuesAreKept = async (
  { field, filterBy }: { readonly field: string; readonly filterBy: string },
  count: (
    parameters: TypesenseSearchParameters,
  ) => Promise<TypesenseSearchResponse>,
) => {
  const refusal = {
    code: "unsupported-feature",
    message: `Typesense keeps no character of a value that ${field} is filtered by, so it cannot compare with it. List the characters in the collection's symbols_to_index, or filter by a value with a letter or a digit.`,
  } satisfies ConstructorParameters<typeof ScoutError>[0];

  try {
    const { found } = await count({ filter_by: filterBy });

    if (found > 0) {
      return;
    }
  } catch (error) {
    if (isRefusedAsEmpty(error)) {
      throw new ScoutError({ ...refusal, cause: error });
    }

    throw error;
  }

  // Nothing is found in a collection without documents either, or behind a
  // scoped key that shows none, and there nothing can be shown by mistake.
  const { found: visible } = await count({});

  if (visible > 0) {
    throw new ScoutError(refusal);
  }
};

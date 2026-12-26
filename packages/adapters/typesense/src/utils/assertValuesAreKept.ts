import { ScoutError } from "@priemskiyyy/scout";

import type { TypesenseProbe } from "src/types/TypesenseProbe";
import type { TypesenseSearchParameters } from "src/types/TypesenseSearchParameters";
import type { TypesenseSearchResponse } from "src/types/TypesenseSearchResponse";

const isRefusedAsEmpty = (error: unknown) =>
  error instanceof Error && error.message.includes("cannot be empty");

/**
 * Refuses the search when Typesense keeps nothing of a value it compares one
 * field with. See `getProbesFromFilter` for what a probe finds.
 */
export const assertValuesAreKept = async (
  { field, equal, everything }: TypesenseProbe,
  count: (
    parameters: TypesenseSearchParameters,
  ) => Promise<TypesenseSearchResponse>,
) => {
  const refusal = {
    code: "unsupported-feature",
    message: `Typesense keeps no character of a value that ${field} is filtered by, so it cannot compare with it. List the characters in the collection's symbols_to_index, or filter by a value with a letter or a digit.`,
  } satisfies ConstructorParameters<typeof ScoutError>[0];

  const isFinding = async (parameters: TypesenseSearchParameters) =>
    (await count(parameters)).found > 0;

  try {
    if (
      (await isFinding({ filter_by: equal })) ||
      (await isFinding({ filter_by: everything }))
    ) {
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
  if (await isFinding({})) {
    throw new ScoutError(refusal);
  }
};

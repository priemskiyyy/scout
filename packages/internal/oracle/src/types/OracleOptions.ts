import type { AnySearchAdapter } from "@priemskiyyy/scout";

import type { OracleDocument } from "src/types/OracleDocument";
import type { OracleField } from "src/types/OracleField";

export type OracleOptions = {
  name: string;
  /**
   * Puts the documents into the engine and answers with its adapter. It has to
   * search `name`, and filter by every field in `fields` exactly.
   */
  createAdapter: (
    documents: readonly OracleDocument[],
  ) => AnySearchAdapter | Promise<AnySearchAdapter>;
  /** The fields a filter may name. Leave out what the engine refuses. */
  fields?: readonly OracleField[];
  /** Fields whose facet counts are compared. */
  facets?: readonly OracleField[];
  /** Strings the engine refuses to filter by, which its own tests cover. */
  without?: readonly string[];
  /** What the engine makes of a string before it compares it. */
  fold?: (text: string) => string;
};

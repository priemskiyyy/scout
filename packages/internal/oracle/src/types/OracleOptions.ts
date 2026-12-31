import type { AnySearchAdapter } from "@priemskiyyy/scout";
import type { OracleDocument } from "src/types/OracleDocument";
import type { OracleField } from "src/types/OracleField";

export type OracleOptions = {
  name: string;
  /**
   * Puts the documents into a collection of that name and answers with its
   * adapter. It has to search `name`, and filter by every field in `fields`
   * exactly. It is called once for each list of documents.
   */
  createAdapter: (
    documents: readonly OracleDocument[],
    collection: string,
  ) => AnySearchAdapter | Promise<AnySearchAdapter>;
  /** Takes a collection away again, when all is played. */
  removeCollection?: (collection: string) => Promise<unknown>;
  /** The fields a filter may name. Leave out what the engine refuses. */
  fields?: readonly OracleField[];
  /** Fields whose facet counts are compared. */
  facets?: readonly OracleField[];
  /** Strings the engine refuses to filter by, which its own tests cover. */
  without?: readonly string[];
  /** The adapter refuses some filters as `unsupported-feature`. They are skipped, and another is played instead. */
  refuses?: boolean;
  /** What the engine makes of a string before it compares it. */
  fold?: (text: string) => string;
  /** What the engine makes of a number before it compares it. */
  round?: (number: number) => number;
};

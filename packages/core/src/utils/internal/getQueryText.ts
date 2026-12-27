import { SWITCH_CHARACTERS } from "src/utils/internal/switchCharacters";

/** The query as an engine gets it, without what a terminal leaves in a copy. */
export const getQueryText = (query: string): string =>
  SWITCH_CHARACTERS.reduce(
    (text, character) => text.replaceAll(character, ""),
    query,
  );

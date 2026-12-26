import { ScoutError } from "@priemskiyyy/scout";

/**
 * A string as Typesense reads it literally: a comma, a bracket, `&&`, `||` and
 * any Unicode are inert between backticks. A backtick would end the value, and
 * Typesense drops that character from every value it compares, so it is left
 * out. A backslash right before the closing backtick would keep the value open,
 * and what follows would be read as a filter, so a space goes between them. It
 * is not part of any token.
 *
 * @example
 * ```ts
 * getQuotedValue("brand", "Acme, Inc."); // "`Acme, Inc.`"
 * ```
 */
export const getQuotedValue = (field: string, value: string): string => {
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

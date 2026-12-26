/**
 * How many UTF-8 bytes Meilisearch compares of a string. It trims the value,
 * decomposes its characters and lowers its letters first, so an `é` counts
 * three bytes and not two.
 *
 * @example
 * ```ts
 * getComparedByteLength(" Café "); // 6
 * ```
 */
export const getComparedByteLength = (value: string): number => {
  let bytes = 0;

  // JavaScript trims U+FEFF, and Meilisearch does not. Another character of
  // three bytes stands for it, so that it is counted.
  const compared = value.replaceAll("\uFEFF", "中").trim();

  for (const character of compared.normalize("NFKD").toLowerCase()) {
    const code = character.codePointAt(0) ?? 0;

    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x8_00) {
      bytes += 2;
    } else if (code < 0x1_00_00) {
      bytes += 3;
    } else {
      bytes += 4;
    }
  }

  return bytes;
};

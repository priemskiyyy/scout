/**
 * At most how many UTF-8 bytes Typesense keeps of a word. In some locales it
 * takes an accent apart first, so an `é` counts three bytes and not two.
 *
 * @example
 * ```ts
 * getComparedByteLength("Café"); // 6
 * ```
 */
export const getComparedByteLength = (word: string): number => {
  let bytes = 0;

  for (const character of word.normalize("NFKD")) {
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

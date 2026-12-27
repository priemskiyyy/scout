/**
 * Shift out, shift in and escape. They switch the alphabet of an old encoding,
 * stand for nothing in a text, and no engine says what it makes of them.
 */
export const SWITCH_CHARACTERS: readonly string[] = [
  "\u000e",
  "\u000f",
  "\u001b",
];

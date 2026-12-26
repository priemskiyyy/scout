/**
 * A `lowerBound` count is exact up to this many matches, MongoDB Search's
 * default threshold, and a lower bound above it.
 */
export const LOWER_BOUND_THRESHOLD = 1000;

// A token keeps 8191 UTF-16 units of a longer string, or one less in front of a
// surrogate pair, and is then equal to every string that begins with them.
export const MAX_TOKEN_LENGTH = 8189;

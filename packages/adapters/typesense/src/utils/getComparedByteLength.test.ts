import { getComparedByteLength } from "src/utils/getComparedByteLength";
import { expect, test } from "vitest";

test.each([
  ["", 0],
  ["Nimbus", 6],
  ["Москва", 12],
  ["日本", 6],
  ["한국", 18],
  ["👟", 4],
  // Typesense may take an accent apart, and not every field does.
  ["é", 3],
])("%s counts %i bytes", (word, bytes) => {
  expect(getComparedByteLength(word)).toBe(bytes);
});

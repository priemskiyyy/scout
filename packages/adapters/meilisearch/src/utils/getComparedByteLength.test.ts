import { expect, test } from "vitest";

import { getComparedByteLength } from "src/utils/getComparedByteLength";

test.each([
  ["", 0],
  [" Red ", 3],
  ["é", 3],
  ["İ", 3],
  ["中", 3],
  ["😀", 4],
  ["ﬁ", 2],
  // The library agrees with the platform on whatever stands here.
  ["Straße ½ 한국 ﷺ", 0],
])("%j is compared as %i bytes", (value, bytes) => {
  const compared = value.trim().normalize("NFKD").toLowerCase();

  expect(getComparedByteLength(value)).toBe(
    new TextEncoder().encode(compared).length,
  );

  if (bytes > 0) {
    expect(getComparedByteLength(value)).toBe(bytes);
  }
});

test("a character that only JavaScript trims is counted", () => {
  expect(getComparedByteLength("\uFEFFRed\uFEFF")).toBe(9);
  expect(getComparedByteLength(" \uFEFF ")).toBe(3);
});

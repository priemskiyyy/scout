import { expect, test } from "vitest";

import { getRetrievableFromWindow } from "src/utils/getRetrievableFromWindow";

test("only whole pages inside of the window can be reached", () => {
  expect(getRetrievableFromWindow(10_000, 20)).toBe(10_000);
  expect(getRetrievableFromWindow(10_000, 30)).toBe(9_990);
  expect(getRetrievableFromWindow(10, 20)).toBe(0);
});

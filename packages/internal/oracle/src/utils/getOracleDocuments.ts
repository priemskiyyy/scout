import fc from "fast-check";

import type { OracleDocument } from "src/types/OracleDocument";
import { NUMBERS } from "src/utils/oracleValues";

const RANDOM_DOCUMENTS = 60;

/**
 * One document for each value alone and in a list, a few with a value on both
 * sides of every bound, and random ones that mix everything.
 */
export const getOracleDocuments = (
  strings: readonly string[],
  seed: number,
): readonly OracleDocument[] => {
  const string = fc.constantFrom(...strings);
  const number = fc.constantFrom(...NUMBERS);

  const random = fc.sample(
    fc.record(
      {
        str: string,
        strs: fc.array(string, { maxLength: 3 }),
        num: number,
        nums: fc.array(number, { maxLength: 3 }),
        flag: fc.boolean(),
        flags: fc.array(fc.boolean(), { maxLength: 2 }),
      },
      { requiredKeys: [] },
    ),
    { seed, numRuns: RANDOM_DOCUMENTS },
  );

  const fields: readonly Omit<OracleDocument, "id" | "name">[] = [
    {},
    { strs: [], nums: [], flags: [] },
    { nums: [1, 10], strs: ["red", "blue"] },
    { nums: [-1, 5] },
    ...strings.map((value) => ({ str: value, strs: [value] })),
    ...NUMBERS.map((value) => ({ num: value, nums: [value] })),
    { flag: true, flags: [true] },
    { flag: false, flags: [false] },
    { flags: [true, false] },
    ...random,
  ];

  return fields.map((field, position) => ({
    id: String(position + 1),
    name: "shoe",
    ...field,
  }));
};

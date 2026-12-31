import { index, Scout, ScoutError } from "@priemskiyyy/scout";
import type { FilterExpression, StandardSchema } from "@priemskiyyy/scout";
import { matchesFilter } from "@priemskiyyy/scout/adapter";
import fc from "fast-check";
import type { OracleDocument } from "src/types/OracleDocument";
import type { OracleField } from "src/types/OracleField";
import type { OracleOptions } from "src/types/OracleOptions";
import { foldDocument, foldFilter } from "src/utils/foldValues";
import { getFilterArbitrary } from "src/utils/getFilterArbitrary";
import { getOracleDocuments } from "src/utils/getOracleDocuments";
import { STRINGS } from "src/utils/oracleValues";
import { afterAll, beforeAll, describe, expect, test } from "vitest";

const ALL_FIELDS: readonly OracleField[] = [
  "str",
  "strs",
  "num",
  "nums",
  "flag",
  "flags",
];

// `SCOUT_SEED=7 SCOUT_RUNS=5000 pnpm test:laws` plays more, and the same again.
const RUNS = Number(process.env["SCOUT_RUNS"] ?? 60);
const SEED = Number(process.env["SCOUT_SEED"] ?? Date.now() % 1_000_000_000);
const TIMEOUT = 60_000 + RUNS * 250;

const isOracleDocument = (value: unknown): value is OracleDocument =>
  typeof value === "object" &&
  value !== null &&
  "id" in value &&
  typeof value.id === "string";

const SAME_DOCUMENTS: readonly OracleDocument[] = ["1", "2", "3"].map((id) => ({
  id,
  name: "shoe",
  str: "red",
  strs: ["red"],
  num: 1,
  nums: [1, 2],
  flag: true,
  flags: [true],
}));

const OracleSchema: StandardSchema<OracleDocument> = {
  "~standard": {
    version: 1,
    vendor: "scout-oracle",
    validate: (value) => {
      if (isOracleDocument(value)) {
        return { value };
      }

      return { issues: [{ message: "Not a document of the oracle." }] };
    },
  },
};

const oracleIndex = index({
  schema: OracleSchema,
  id: (document) => document.id,
  searchable: ["name"],
  filterable: ["str", "strs", "num", "nums", "flag", "flags"],
  facetable: {
    str: "string",
    strs: "string",
    num: "number",
    nums: "number",
    flag: "boolean",
    flags: "boolean",
  },
  sorts: { up: { num: "asc" }, down: { num: "desc" } },
});

const isRefusal = (error: unknown) =>
  error instanceof ScoutError && error.code === "unsupported-feature";

const countValues = (
  documents: readonly OracleDocument[],
  field: OracleField,
) => {
  const counts = new Map<unknown, number>();

  for (const document of documents) {
    const value: unknown = document[field];
    const values: readonly unknown[] = Array.isArray(value) ? value : [value];

    for (const each of new Set(values)) {
      if (each !== undefined) {
        counts.set(each, (counts.get(each) ?? 0) + 1);
      }
    }
  }

  return counts;
};

/**
 * Registers the laws that every engine has to keep, whatever is asked:
 *
 * 1. a filter finds what `matchesFilter` finds in the plain list,
 * 2. all pages together are that list, without a gap and without a double,
 * 3. an exact total and every facet count are those of that list,
 * 4. a sort orders it.
 *
 * A failure prints the seed and the shortest filter that still fails.
 */
export const testAgainstTruth = ({
  name,
  createAdapter,
  removeCollection,
  fields = ALL_FIELDS,
  facets = [],
  without = [],
  refuses = false,
  fold = (text) => text,
  round = (number) => number,
}: OracleOptions) => {
  const seen = { text: fold, number: round };
  const strings = STRINGS.filter((value) => !without.includes(value));

  describe.each([
    {
      world: "documents that differ",
      collection: "oracle",
      documents: getOracleDocuments(strings, SEED),
    },
    // Engines go wrong where a filter leaves all of them or none.
    {
      world: "documents that are all the same",
      collection: "oracle_same",
      documents: SAME_DOCUMENTS,
    },
  ])("$world", ({ documents, collection }) => {
    const getProducts = async () => {
      const scout = new Scout({
        indexes: { oracle: oracleIndex },
        adapters: { oracle: await createAdapter(documents, collection) },
      });

      return scout.index("oracle");
    };

    const holder: { products?: Awaited<ReturnType<typeof getProducts>> } = {};

    beforeAll(async () => {
      holder.products = await getProducts();
    });

    afterAll(async () => {
      await removeCollection?.(collection);
    });

    const findTruth = (filter: FilterExpression) => {
      const folded = foldFilter(filter, seen);

      return documents.filter((document) =>
        matchesFilter(folded, foldDocument(document, seen)),
      );
    };

    const checkLaws = async (
      filter: FilterExpression,
      size: number,
      sort: "relevance" | "up" | "down",
    ) => {
      const { products } = holder;

      if (products === undefined) {
        throw new Error("The engine was not filled.");
      }

      const truth = findTruth(filter);

      const search = products
        .search("")
        .where(() => filter)
        .sort(sort)
        .facets(...facets)
        .page({ size });

      const found: OracleDocument[] = [];
      let current = 1;

      for (;;) {
        const result = await search
          .page({ current })
          .execute()
          .catch((error: unknown) => {
            // Skips this filter, and another one is played in its place.
            fc.pre(!(refuses && isRefusal(error)));

            throw error;
          });

        found.push(...result.hits.map((hit) => hit.document));

        if (result.total.accuracy === "exact") {
          expect(result.total.value).toBe(truth.length);
        }

        for (const field of facets) {
          const counts = countValues(truth, field);

          const { values, exhaustive } = result.facets[field];

          for (const { value, count } of values) {
            expect({ field, value, count }).toEqual({
              field,
              value,
              count: counts.get(value) ?? 0,
            });
          }

          // An engine that says it listed every value has left none out.
          if (exhaustive === true) {
            expect({
              field,
              listed: values.filter(({ count }) => count > 0).length,
            }).toEqual({ field, listed: counts.size });
          }
        }

        if (result.page.next === null) {
          break;
        }

        current += 1;
        // Each page before the last one is full, so this ends.
        expect(current).toBeLessThanOrEqual(documents.length + 1);
      }

      const ids = found.map((document) => document.id);

      expect([...ids].sort()).toEqual(truth.map(({ id }) => id).sort());

      const numbers = found.flatMap((document) => document.num ?? []);

      if (sort === "up") {
        expect(numbers).toEqual(
          [...numbers].sort((left, right) => left - right),
        );
      }

      if (sort === "down") {
        expect(numbers).toEqual(
          [...numbers].sort((left, right) => right - left),
        );
      }
    };

    test(
      `${name} finds what matchesFilter finds, on every page and in every order (seed ${SEED})`,
      async () => {
        await fc.assert(
          fc.asyncProperty(
            getFilterArbitrary(fields, strings),
            fc.constantFrom(7, 20, 100),
            fc.constantFrom("relevance", "up", "down"),
            checkLaws,
          ),
          { seed: SEED, numRuns: RUNS },
        );
      },
      TIMEOUT,
    );
  });
};

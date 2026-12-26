import type { FilterExpression } from "@priemskiyyy/scout";
import { matchesFilter } from "@priemskiyyy/scout/adapter";
import { expect, test } from "vitest";

import { findIds, open, RECORDS } from "hidden/world";

const VALUES: Readonly<Record<string, readonly (string | number | boolean)[]>> =
  {
    artist: [
      "Nina Simone",
      "a\\",
      "a AND b",
      'The "Quotes"',
      'x" OR hidden = true',
      "nobody",
    ],
    tags: ["blues", "a\\", 'x" OR hidden = true'],
    year: [1958, 1959, 1965],
    scores: [1, 3, 5, 7],
  };

const comparisons = Object.entries(VALUES).flatMap(([field, values]) =>
  values.flatMap((value): FilterExpression[] => [
    { type: "comparison", field, operator: "eq", value },
    { type: "comparison", field, operator: "neq", value },
    { type: "comparison", field, operator: "in", value: [value, "blues"] },
    { type: "comparison", field, operator: "not-in", value: [value, "a\\"] },
    ...(typeof value !== "number"
      ? []
      : ([
          { type: "comparison", field, operator: "gt", value },
          { type: "comparison", field, operator: "gte", value },
          { type: "comparison", field, operator: "lt", value },
          { type: "comparison", field, operator: "lte", value },
          {
            type: "comparison",
            field,
            operator: "between",
            value: [value, value + 1],
          },
        ] satisfies FilterExpression[])),
  ]),
);

const expectTruth = async (filters: readonly FilterExpression[]) => {
  for (const filter of filters) {
    expect({ filter, ids: await findIds(filter) }).toEqual({
      filter,
      ids: RECORDS.filter((record) => matchesFilter(filter, record))
        .map(({ id }) => id)
        .sort(),
    });
  }
};

const not = (expression: FilterExpression): FilterExpression => ({
  type: "not",
  expression,
});

test("every single filter finds the right records", () =>
  expectTruth(comparisons));

test("every negated filter finds the others", () =>
  expectTruth(comparisons.map(not)));

test("groups and negated groups find the right records", async () => {
  const pairs = comparisons.flatMap((first, position) => {
    const second = comparisons[(position * 7 + 3) % comparisons.length];

    if (second === undefined) {
      return [];
    }

    return (["and", "or"] satisfies ("and" | "or")[]).flatMap((type) => {
      const group: FilterExpression = {
        type,
        expressions: [
          first,
          {
            type: type === "and" ? "or" : "and",
            expressions: [second, not(first)],
          },
        ],
      };

      return [group, not(group)];
    });
  });

  await expectTruth(pairs);
});

test("the pages are one list, and the last one ends it", async () => {
  const { discs } = open();
  const search = discs.search("").page({ size: 3 });
  const ids: string[] = [];
  let next: number | null | "unknown" = 1;

  while (typeof next === "number") {
    const result = await search.page({ current: next }).execute();

    ids.push(...result.hits.map((hit) => hit.id));
    next = result.page.next;
  }

  expect(next).toBeNull();
  expect(ids).toEqual(RECORDS.map(({ id }) => id));
});

test("a capped count is a lower bound, and paging goes on past it", async () => {
  const { discs } = open(
    Array.from({ length: 130 }, (_, position) => ({
      id: String(position),
      title: "blue",
    })),
  );

  const result = await discs
    .search("")
    .page({ current: 2, size: 50 })
    .execute();

  expect(result.total).toEqual({
    value: 100,
    accuracy: "lower-bound",
    scope: "matches",
  });
  expect(result.page.next).toBe("unknown");
});

test("an uncapped count is exact, and the time is the engine's", async () => {
  const result = await open().discs.search("blues").execute();

  expect(result.total).toEqual({
    value: 2,
    accuracy: "exact",
    scope: "matches",
  });
  expect(result.took).toEqual({ milliseconds: 3, source: "provider" });
});

test("a facet says whether values were left out", async () => {
  const result = await open()
    .discs.search("")
    .facets("artist", "hidden")
    .execute();

  expect(result.facets.artist.values).toHaveLength(5);
  expect(result.facets.artist.exhaustive).toBe(false);
  expect(result.facets.hidden.exhaustive).toBe(true);
  expect(result.facets.hidden.values).toContainEqual({ value: true, count: 2 });
});

test("a highlight is parts, and a record cannot forge one", async () => {
  const result = await open()
    .discs.search("roots")
    .highlight("title")
    .execute();

  expect(result.hits[0]?.highlights.title).toEqual([
    {
      path: ["title"],
      parts: [
        { text: "Blues <em>and</em> ", matched: false },
        { text: "roots", matched: true },
      ],
      truncated: false,
    },
  ]);
});

test("the markers are made for each search", async () => {
  const { discs, sent } = open();

  await discs.search("blues").highlight("title").execute();
  await discs.search("blues").highlight("title").execute();

  expect(sent[0]?.query.mark?.open).not.toBe(sent[1]?.query.mark?.open);
});

test("one sort is served in both directions", async () => {
  const { discs } = open();
  const newest = await discs.search("").sort("newest").execute();

  expect(
    newest.hits.map((hit) => hit.document.year ?? null).slice(0, 2),
  ).toEqual([1970, 1965]);
  expect(newest.hits.at(-1)?.id).toBe("4");
});

test("what Quarry cannot do is refused before anything is sent", async () => {
  const { discs, sent } = open();

  await expect(discs.search("").sort("both").execute()).rejects.toMatchObject({
    code: "unsupported-feature",
  });
  await expect(
    discs.search("").page({ size: 51 }).execute(),
  ).rejects.toMatchObject({
    code: "unsupported-feature",
  });
  expect(sent).toHaveLength(0);
});

test("the search can be cancelled on the wire", async () => {
  const { discs, sent } = open();
  const controller = new AbortController();
  const pending = discs.search("").execute({ signal: controller.signal });

  controller.abort();

  await expect(pending).rejects.toMatchObject({ code: "aborted" });
  expect(sent[0]?.signal?.aborted).toBe(true);
});

test("a fingerprint names the shelf", () => {
  expect(open().adapter.fingerprint()).toContain("shop");
});

test("a profile searches its own fields", async () => {
  const result = await open().discs.search("art").profile("titles").execute();

  expect(result.hits).toEqual([]);
});

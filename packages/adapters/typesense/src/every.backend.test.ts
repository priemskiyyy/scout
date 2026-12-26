import { index, Scout } from "@priemskiyyy/scout";
import type { FilterExpression, StandardSchema } from "@priemskiyyy/scout";
import { typesense } from "src/typesense";
import { Client } from "typesense";
import { afterAll, beforeAll, expect, test } from "vitest";

// Up to version 28 Typesense takes some filters that leave no document for no
// filter at all. So here every document has the value that is excluded.
type Item = {
  id: string;
  name: string;
  int: number;
  long: number;
  float: number;
  ints: number[];
  floats: number[];
  flag: boolean;
  flags: boolean[];
  text: string;
  texts: string[];
};

const ItemSchema: StandardSchema<Item> = {
  "~standard": {
    version: 1,
    vendor: "scout-test",
    validate: (value) => ({ value: JSON.parse(JSON.stringify(value)) }),
  },
};

const COLLECTION = "every";
const FACETS = "facets";
const url = new URL(process.env["TYPESENSE_URL"] ?? "http://localhost:8108");

const client = new Client({
  nodes: [
    {
      host: url.hostname,
      port: Number(url.port),
      protocol: url.protocol.replace(":", ""),
    },
  ],
  apiKey: "scout-backend-test",
  connectionTimeoutSeconds: 10,
});

const items = new Scout({
  indexes: {
    items: index({
      schema: ItemSchema,
      id: ({ id }) => id,
      searchable: ["name"],
      filterable: [
        "name",
        "int",
        "long",
        "float",
        "ints",
        "floats",
        "flag",
        "flags",
        "text",
        "texts",
      ],
    }),
  },
  adapters: { items: typesense({ client, collection: COLLECTION }) },
}).index("items");

beforeAll(async () => {
  await client.collections().create({
    name: COLLECTION,
    fields: [
      { name: "name", type: "string" },
      { name: "int", type: "int32" },
      { name: "long", type: "int64" },
      { name: "float", type: "float" },
      { name: "ints", type: "int32[]" },
      { name: "floats", type: "float[]" },
      { name: "flag", type: "bool" },
      { name: "flags", type: "bool[]" },
      { name: "text", type: "string" },
      { name: "texts", type: "string[]" },
    ],
  });

  await client
    .collections(COLLECTION)
    .documents()
    .import(
      Array.from({ length: 30 }, (_, position) => {
        const isEven = position % 2 === 0;
        const number = isEven ? 1 : 2;

        return {
          id: String(position),
          name: "shoe",
          int: number,
          long: number,
          float: number + 0.5,
          ints: [number],
          floats: [number + 0.5],
          flag: isEven,
          flags: [isEven],
          text: isEven ? "a" : "b",
          texts: [isEven ? "a" : "b"],
        };
      }),
      { action: "create" },
    );
});

afterAll(async () => {
  await client.collections(COLLECTION).delete();
  await client.collections(FACETS).delete();
});

const NOTHING = { value: 0, accuracy: "exact", scope: "matches" };

const getSet = (
  field: string,
  value: readonly (string | number | boolean)[],
): FilterExpression => ({
  type: "comparison",
  field,
  operator: "not-in",
  value,
});

const getNegatedRange = (
  field: string,
  operator: "gt" | "gte" | "lt" | "lte",
  value: number,
): FilterExpression => ({
  type: "not",
  expression: { type: "comparison", field, operator, value },
});

const NUMBERS = ["int", "long", "ints"];

test.each<FilterExpression>([
  ...NUMBERS.map((field) => getSet(field, [1, 2])),
  getSet("float", [1.5, 2.5]),
  getSet("floats", [1.5, 2.5]),
  getSet("flag", [true, false]),
  getSet("flags", [true, false]),
  getSet("text", ["a", "b"]),
  getSet("texts", ["a", "b"]),
  ...[...NUMBERS, "float", "floats"].flatMap((field) => [
    getNegatedRange(field, "gt", 0),
    getNegatedRange(field, "gte", 1),
    getNegatedRange(field, "lt", 9),
    getNegatedRange(field, "lte", 3),
  ]),
  // The lowest number of the type.
  getNegatedRange("int", "gte", -2_147_483_648),
  {
    type: "not",
    expression: {
      type: "comparison",
      field: "ints",
      operator: "between",
      value: [0, 9],
    },
  },
])("a filter that excludes every document finds none: %j", async (filter) => {
  const alone = await items
    .search("")
    .where(() => filter)
    .execute();

  // Beside another filter, in front of it and behind.
  const beside = await items
    .search("")
    .where((item) => item.name.eq("shoe"))
    .where(() => filter)
    .where((item) => item.name.eq("shoe"))
    .execute();

  expect([alone.total, beside.total]).toEqual([NOTHING, NOTHING]);
});

test("one value that every document has is excluded, and one that half have hides those", async () => {
  const search = items.search("");

  const everybody = await search
    .where((item) => item.name.neq("shoe"))
    .execute();

  const half = await search.where((item) => item.int.neq(1)).execute();
  const flags = await search.where((item) => item.flag.neq(true)).execute();

  expect(everybody.total).toEqual(NOTHING);
  expect(half.total).toEqual({ ...NOTHING, value: 15 });
  expect(flags.total).toEqual({ ...NOTHING, value: 15 });
});

test("a facet that Typesense may have cut does not call itself complete", async () => {
  await client.collections().create({
    name: FACETS,
    fields: [
      { name: "name", type: "string" },
      { name: "text", type: "string", facet: true },
    ],
  });

  await client
    .collections(FACETS)
    .documents()
    .import(
      Array.from({ length: 24 }, (_, position) => ({
        id: String(position),
        name: "shoe",
        text: `value ${position % 12}`,
      })),
      { action: "create" },
    );

  const facets = new Scout({
    indexes: {
      items: index({
        schema: ItemSchema,
        id: ({ id }) => id,
        searchable: ["name"],
        facetable: { text: "string" },
      }),
    },
    adapters: { items: typesense({ client, collection: FACETS }) },
  })
    .index("items")
    .search("")
    .facets("text");

  const cut = await facets.execute();
  const complete = await facets.provider({ max_facet_values: 50 }).execute();

  expect(cut.facets.text.values).toHaveLength(10);
  expect(cut.facets.text.exhaustive).not.toBe(true);
  expect(complete.facets.text.values).toHaveLength(12);
  expect(complete.facets.text.exhaustive).toBe(true);
});

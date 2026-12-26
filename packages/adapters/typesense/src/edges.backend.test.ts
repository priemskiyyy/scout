import { index, Scout } from "@priemskiyyy/scout";
import type { FilterExpression, StandardSchema } from "@priemskiyyy/scout";
import { Client } from "typesense";
import { afterAll, beforeAll, expect, test } from "vitest";

import { typesense } from "src/typesense";

// What the conformance corpus does not hold: values that Typesense's own
// quoting trips over, and documents whose fields are lists or missing.
type Edge = {
  id: string;
  label?: string;
  visible: boolean;
  scores?: readonly number[];
};

const EDGES: readonly Edge[] = [
  { id: "1", label: "a\\", visible: true, scores: [1, 10] },
  { id: "2", label: "blue", visible: true, scores: [2, 3] },
  { id: "3", label: "green", visible: false, scores: [] },
  { id: "4", visible: false },
];

const EdgeSchema: StandardSchema<Edge> = {
  "~standard": {
    version: 1,
    vendor: "scout-test",
    validate: (value) => {
      const edge = EDGES.find((candidate) => {
        return (
          typeof value === "object" &&
          value !== null &&
          "id" in value &&
          value.id === candidate.id
        );
      });

      if (edge === undefined) {
        return { issues: [{ message: "Not an edge." }] };
      }

      return { value: edge };
    },
  },
};

const COLLECTION = "edges";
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

const edges = new Scout({
  indexes: {
    edges: index({
      schema: EdgeSchema,
      id: (edge) => edge.id,
      searchable: ["label"],
      filterable: ["label", "visible", "scores"],
    }),
  },
  adapters: { edges: typesense({ client, collection: COLLECTION }) },
}).index("edges");

const findIds = async (filter: FilterExpression) => {
  const result = await edges
    .search("")
    .where(() => filter)
    .execute();

  return result.hits.map((hit) => hit.id).sort();
};

beforeAll(async () => {
  await client.collections().create({
    name: COLLECTION,
    fields: [
      { name: "label", type: "string", optional: true },
      { name: "visible", type: "bool" },
      { name: "scores", type: "float[]", optional: true },
    ],
  });

  await client
    .collections(COLLECTION)
    .documents()
    .import([...EDGES], { action: "create" });
});

afterAll(async () => {
  await client.collections(COLLECTION).delete();
});

test("a value that ends in a backslash cannot turn the next one into a filter", async () => {
  expect(
    await findIds({
      type: "and",
      expressions: [
        { type: "comparison", field: "visible", operator: "eq", value: true },
        {
          type: "comparison",
          field: "label",
          operator: "in",
          value: ["a\\", "b`] || visible:=false || label:=[`q"],
        },
      ],
    }),
  ).toEqual(["1"]);
});

test("every value of a set is found beside one that ends in a backslash", async () => {
  expect(
    await findIds({
      type: "comparison",
      field: "label",
      operator: "in",
      value: ["a\\", "blue"],
    }),
  ).toEqual(["1", "2"]);
});

// The list of the first document holds a score on both sides of 5, and the last
// document has no scores at all.
test.each<[string, FilterExpression, string[]]>([
  [
    "gt",
    { type: "comparison", field: "scores", operator: "gt", value: 5 },
    ["2", "3", "4"],
  ],
  [
    "gte",
    { type: "comparison", field: "scores", operator: "gte", value: 3 },
    ["3", "4"],
  ],
  [
    "lt",
    { type: "comparison", field: "scores", operator: "lt", value: 2 },
    ["2", "3", "4"],
  ],
  [
    "lte",
    { type: "comparison", field: "scores", operator: "lte", value: 2 },
    ["3", "4"],
  ],
  [
    "between",
    {
      type: "comparison",
      field: "scores",
      operator: "between",
      value: [5, 20],
    },
    ["2", "3", "4"],
  ],
])(
  "a negated %s finds every document that the range does not",
  async (_operator, expression, ids) => {
    expect(await findIds({ type: "not", expression })).toEqual(ids);
  },
);

test("a range counts a document once, however many values of its list are inside", async () => {
  const result = await edges
    .search("")
    .where((edge) => edge.scores.between(1, 20))
    .execute();

  expect(result.hits.map((hit) => hit.id).sort()).toEqual(["1", "2"]);
  expect(result.total).toEqual({
    value: 2,
    accuracy: "exact",
    scope: "matches",
  });
});

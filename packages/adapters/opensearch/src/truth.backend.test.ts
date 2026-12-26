import { Client } from "@opensearch-project/opensearch";
import { testAgainstTruth } from "@priemskiyyy/scout-oracle";
import { opensearch } from "src/opensearch";
import { afterAll } from "vitest";

const client = new Client({
  node: process.env["OPENSEARCH_URL"] ?? "http://localhost:9201",
});

afterAll(async () => {
  await client.close();
});

testAgainstTruth({
  name: "opensearch",
  facets: ["str", "strs", "num", "flag"],
  removeCollection: (index) => client.indices.delete({ index }),
  createAdapter: async (documents, index) => {
    await client.indices.create({
      index,
      body: {
        mappings: {
          dynamic: "strict",
          properties: {
            id: { type: "keyword" },
            name: { type: "text" },
            str: { type: "keyword" },
            strs: { type: "keyword" },
            num: { type: "double" },
            nums: { type: "double" },
            flag: { type: "boolean" },
            flags: { type: "boolean" },
          },
        },
      },
    });

    await client.bulk({
      index,
      refresh: true,
      body: documents.flatMap((document) => [
        { index: { _id: document.id } },
        document,
      ]),
    });

    return opensearch({ client, index });
  },
});

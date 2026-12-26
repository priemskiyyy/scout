import { Client } from "@opensearch-project/opensearch";
import { testAgainstTruth } from "@priemskiyyy/scout-oracle";
import { afterAll } from "vitest";

import { opensearch } from "src/opensearch";

const INDEX = "oracle";

const client = new Client({
  node: process.env["OPENSEARCH_URL"] ?? "http://localhost:9201",
});

afterAll(async () => {
  await client.indices.delete({ index: INDEX });
  await client.close();
});

testAgainstTruth({
  name: "opensearch",
  facets: ["str", "strs", "num", "flag"],
  createAdapter: async (documents) => {
    await client.indices.create({
      index: INDEX,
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
      index: INDEX,
      refresh: true,
      body: documents.flatMap((document) => [
        { index: { _id: document.id } },
        document,
      ]),
    });

    return opensearch({ client, index: INDEX });
  },
});

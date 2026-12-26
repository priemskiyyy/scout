import { Client } from "@elastic/elasticsearch";
import { testAgainstTruth } from "@priemskiyyy/scout-oracle";
import { afterAll } from "vitest";

import { elasticsearch } from "src/elasticsearch";

const INDEX = "oracle";

const client = new Client({
  node: process.env["ELASTICSEARCH_URL"] ?? "http://localhost:9200",
});

afterAll(async () => {
  await client.indices.delete({ index: INDEX });
  await client.close();
});

testAgainstTruth({
  name: "elasticsearch",
  facets: ["str", "strs", "num", "flag"],
  createAdapter: async (documents) => {
    await client.indices.create({
      index: INDEX,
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
    });

    await client.bulk({
      index: INDEX,
      refresh: true,
      operations: documents.flatMap((document) => [
        { index: { _id: document.id } },
        document,
      ]),
    });

    return elasticsearch({ client, index: INDEX });
  },
});

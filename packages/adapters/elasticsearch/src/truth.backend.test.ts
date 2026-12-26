import { Client } from "@elastic/elasticsearch";
import { testAgainstTruth } from "@priemskiyyy/scout-oracle";
import { elasticsearch } from "src/elasticsearch";
import { afterAll } from "vitest";

const client = new Client({
  node: process.env["ELASTICSEARCH_URL"] ?? "http://localhost:9200",
});

afterAll(async () => {
  await client.close();
});

testAgainstTruth({
  name: "elasticsearch",
  facets: ["str", "strs", "num", "flag"],
  removeCollection: (index) => client.indices.delete({ index }),
  createAdapter: async (documents, index) => {
    await client.indices.create({
      index,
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
      index,
      refresh: true,
      operations: documents.flatMap((document) => [
        { index: { _id: document.id } },
        document,
      ]),
    });

    return elasticsearch({ client, index });
  },
});

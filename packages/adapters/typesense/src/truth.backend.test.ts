import { testAgainstTruth } from "@priemskiyyy/scout-oracle";
import { Client } from "typesense";
import { afterAll } from "vitest";

import { typesense } from "src/typesense";

const COLLECTION = "oracle";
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

afterAll(async () => {
  await client.collections(COLLECTION).delete();
});

testAgainstTruth({
  name: "typesense",
  // Refused as empty: by the adapter, or by the server once the punctuation is
  // gone. It writes an accent as its plain letter, but only in the index.
  without: ["", "`", "*", "é"],
  // How Typesense compares strings, which the README names.
  fold: (text) =>
    text
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\p{Extended_Pictographic}\s]/gu, "")
      .split(/\s+/)
      .filter((word) => word !== "")
      .join(" "),
  // A facet lists the spelling of one document for all that compare equal.
  facets: ["flag"],
  createAdapter: async (documents) => {
    await client.collections().create({
      name: COLLECTION,
      fields: [
        { name: "name", type: "string" },
        { name: "str", type: "string", optional: true },
        { name: "strs", type: "string[]", optional: true },
        { name: "num", type: "float", optional: true },
        { name: "nums", type: "float[]", optional: true },
        { name: "flag", type: "bool", optional: true, facet: true },
        { name: "flags", type: "bool[]", optional: true },
      ],
    });

    await client
      .collections(COLLECTION)
      .documents()
      .import([...documents], { action: "create" });

    return typesense({ client, collection: COLLECTION });
  },
});

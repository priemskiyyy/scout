import { testAgainstTruth } from "@priemskiyyy/scout-oracle";
import { Meilisearch } from "meilisearch";
import { afterAll } from "vitest";

import { meilisearch } from "src/meilisearch";

const UID = "oracle";

const client = new Meilisearch({
  host: process.env["MEILISEARCH_URL"] ?? "http://localhost:7700",
  apiKey: "scout-backend-test-master-key",
});

afterAll(async () => {
  await client.deleteIndex(UID).waitTask();
});

testAgainstTruth({
  name: "meilisearch",
  // The adapter refuses an empty string.
  without: [""],
  // How Meilisearch compares strings, which the README names.
  fold: (text) => text.trim().normalize("NFKD").toLowerCase(),
  facets: ["num", "flag"],
  createAdapter: async (documents) => {
    await client.createIndex(UID, { primaryKey: "id" }).waitTask();
    await client
      .index(UID)
      .updateSettings({
        searchableAttributes: ["name"],
        filterableAttributes: ["str", "strs", "num", "nums", "flag", "flags"],
        sortableAttributes: ["num"],
      })
      .waitTask();
    await client
      .index(UID)
      .addDocuments([...documents])
      .waitTask();

    return meilisearch({ index: client.index(UID) });
  },
});

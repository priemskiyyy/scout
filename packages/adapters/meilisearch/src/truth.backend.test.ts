import { testAgainstTruth } from "@priemskiyyy/scout-oracle";
import { Meilisearch } from "meilisearch";
import { meilisearch } from "src/meilisearch";

const client = new Meilisearch({
  host: process.env["MEILISEARCH_URL"] ?? "http://localhost:7700",
  apiKey: "scout-backend-test-master-key",
});

testAgainstTruth({
  name: "meilisearch",
  // The adapter refuses an empty string.
  without: [""],
  // How Meilisearch compares strings, which the README names.
  fold: (text) => text.trim().normalize("NFKD").toLowerCase(),
  facets: ["num", "flag"],
  removeCollection: (uid) => client.deleteIndex(uid).waitTask(),
  createAdapter: async (documents, uid) => {
    await client.createIndex(uid, { primaryKey: "id" }).waitTask();
    await client
      .index(uid)
      .updateSettings({
        searchableAttributes: ["name"],
        filterableAttributes: ["str", "strs", "num", "nums", "flag", "flags"],
        sortableAttributes: ["num"],
      })
      .waitTask();
    await client
      .index(uid)
      .addDocuments([...documents])
      .waitTask();

    return meilisearch({ index: client.index(uid) });
  },
});

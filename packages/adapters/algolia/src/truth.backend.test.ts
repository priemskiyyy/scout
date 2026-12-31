import { testAgainstTruth } from "@priemskiyyy/scout-oracle";
import { algolia } from "src/algolia";
import {
  client,
  createHostedIndex,
  deleteHostedIndex,
  getHostedName,
} from "src/hostedAlgolia.fixture";

const RUN = getHostedName("");

testAgainstTruth({
  name: "algolia",
  // The adapter refuses a blank string.
  without: [""],
  // Algolia's filters are an AND of ORs, and the adapter refuses the rest.
  refuses: true,
  // How Algolia compares strings and numbers, which the README names.
  fold: (text) =>
    text.trim().normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase(),
  round: (number) => Math.trunc(number * 1_000) / 1_000,
  facets: ["num", "flag"],
  removeCollection: (collection) =>
    deleteHostedIndex(`${RUN}${collection}`, ["up", "down"]),
  createAdapter: async (documents, collection) => {
    const indexName = `${RUN}${collection}`;

    await createHostedIndex(
      indexName,
      {
        searchableAttributes: ["name"],
        attributesForFaceting: ["str", "strs", "num", "nums", "flag", "flags"],
        maxValuesPerFacet: 1_000,
      },
      { up: "asc(num)", down: "desc(num)" },
      documents.map((document) => ({ ...document, objectID: document.id })),
    );

    return algolia({
      client,
      indexName,
      replicas: { up: `${indexName}_up`, down: `${indexName}_down` },
    });
  },
});

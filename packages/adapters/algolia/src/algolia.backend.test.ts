import { testSearchAdapter } from "@priemskiyyy/scout/testing";
import { algolia } from "src/algolia";
import { ALGOLIA_FAKE_PRODUCTS, productIndex } from "src/algolia.fixture";
import {
  client,
  createHostedIndex,
  deleteHostedIndex,
  getHostedName,
} from "src/hostedAlgolia.fixture";
import { afterAll, beforeAll } from "vitest";

// The index is seeded with the fake's own corpus, so the conformance suite
// checks the same documents here that the fake answers with elsewhere.
const INDEX = getHostedName("products");

beforeAll(async () => {
  await createHostedIndex(
    INDEX,
    {
      searchableAttributes: ["title", "brand"],
      attributesForFaceting: ["brand", "price", "tags"],
    },
    { priceAsc: "asc(price)" },
    ALGOLIA_FAKE_PRODUCTS,
  );
});

afterAll(async () => {
  await deleteHostedIndex(INDEX, ["priceAsc"]);
});

testSearchAdapter({
  name: "algolia against hosted Algolia",
  index: productIndex,
  createAdapter: () =>
    algolia({
      client,
      indexName: INDEX,
      replicas: { priceAsc: `${INDEX}_priceAsc` },
      profiles: { titles: { typoTolerance: false } },
    }),
  evaluates: true,
  fixtures: {
    query: "running",
    equality: { field: "brand", value: "acme" },
    range: { field: "price", min: 10, max: 100 },
  },
});

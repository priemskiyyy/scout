import { Client } from "@opensearch-project/opensearch";
import { Scout, index } from "@priemskiyyy/scout";
import type { StandardSchema } from "@priemskiyyy/scout";
import { opensearch } from "src/opensearch";
import { afterAll, beforeAll, expect, test } from "vitest";

type Product = { id: string; brand: string };

const ProductSchema: StandardSchema<Product> = {
  "~standard": {
    version: 1,
    vendor: "scout-test",
    validate: (value) => ({ value: JSON.parse(JSON.stringify(value)) }),
  },
};

const INDEX = "ignored";

// The first two are the longest that the index keeps, and the others too long.
const BRANDS = [
  "a".repeat(256),
  "😀".repeat(128),
  "b".repeat(257),
  "😀".repeat(129),
];

const client = new Client({
  node: process.env["OPENSEARCH_URL"] ?? "http://localhost:9201",
});

const products = new Scout({
  indexes: {
    products: index({
      schema: ProductSchema,
      id: ({ id }) => id,
      searchable: ["brand"],
      filterable: ["brand"],
    }),
  },
  adapters: {
    products: opensearch({
      client,
      index: INDEX,
      ignoreAbove: { brand: 256 },
    }),
  },
}).index("products");

beforeAll(async () => {
  await client.indices.create({
    index: INDEX,
    body: {
      mappings: {
        properties: { brand: { type: "keyword", ignore_above: 256 } },
      },
    },
  });
  await client.bulk({
    index: INDEX,
    refresh: true,
    body: BRANDS.flatMap((brand, id) => [
      { index: { _id: String(id) } },
      { id: String(id), brand },
    ]),
  });
});

afterAll(async () => {
  await client.indices.delete({ index: INDEX });
  await client.close();
});

test("a value is found and hidden exactly, or refused where the index leaves it out", async () => {
  for (const [position, brand] of BRANDS.entries()) {
    const search = products.search("");
    const hidden = search.where((product) => product.brand.neq(brand));

    if (position > 1) {
      await expect(hidden.execute()).rejects.toMatchObject({
        code: "unsupported-feature",
      });

      continue;
    }

    const found = await search
      .where((product) => product.brand.eq(brand))
      .execute();

    const others = await hidden.execute();

    expect(found.hits.map((hit) => hit.document.brand)).toEqual([brand]);
    expect(others.hits).toHaveLength(BRANDS.length - 1);
  }
});

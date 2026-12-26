import { testAgainstTruth } from "@priemskiyyy/scout-oracle";
import type { OracleDocument } from "@priemskiyyy/scout-oracle";
import { MongoClient } from "mongodb";
import { setTimeout } from "node:timers/promises";
import { afterAll } from "vitest";

import { mongodb } from "src/mongodb";

const client = new MongoClient(
  process.env["MONGODB_URL"] ??
    "mongodb://localhost:27017/?directConnection=true",
);

const collection = client.db("shop").collection<OracleDocument>("oracle");

const isQueryable = async (): Promise<boolean> => {
  const [description] = await collection.listSearchIndexes("default").toArray();

  return (
    description !== undefined &&
    "queryable" in description &&
    description.queryable === true
  );
};

afterAll(async () => {
  await collection.drop();
  await client.close();
});

testAgainstTruth({
  name: "mongodb",
  facets: ["str", "strs"],
  createAdapter: async (documents) => {
    await client.connect();
    await collection.insertMany([...documents]);
    await collection.createSearchIndex({
      name: "default",
      definition: {
        mappings: {
          dynamic: false,
          fields: {
            name: { type: "string" },
            str: { type: "token" },
            strs: { type: "token" },
            num: { type: "number" },
            nums: { type: "number" },
            flag: { type: "boolean" },
            flags: { type: "boolean" },
          },
        },
      },
    });

    while (!(await isQueryable())) {
      await setTimeout(1_000);
    }

    return mongodb({ collection, tokens: ["str", "strs"] });
  },
});

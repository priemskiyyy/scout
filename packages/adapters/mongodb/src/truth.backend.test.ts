import { setTimeout } from "node:timers/promises";
import { testAgainstTruth } from "@priemskiyyy/scout-oracle";
import type { OracleDocument } from "@priemskiyyy/scout-oracle";
import { MongoClient } from "mongodb";
import { mongodb } from "src/mongodb";
import { afterAll } from "vitest";

const client = new MongoClient(
  process.env["MONGODB_URL"] ??
    "mongodb://localhost:27017/?directConnection=true",
);

const getCollection = (name: string) =>
  client.db("shop").collection<OracleDocument>(name);

const isQueryable = async (
  collection: ReturnType<typeof getCollection>,
): Promise<boolean> => {
  const [description] = await collection.listSearchIndexes("default").toArray();

  return (
    description !== undefined &&
    "queryable" in description &&
    description.queryable === true
  );
};

afterAll(async () => {
  await client.close();
});

testAgainstTruth({
  name: "mongodb",
  facets: ["str", "strs"],
  removeCollection: (name) => getCollection(name).drop(),
  createAdapter: async (documents, name) => {
    const collection = getCollection(name);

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

    while (!(await isQueryable(collection))) {
      await setTimeout(1_000);
    }

    return mongodb({ collection, tokens: ["str", "strs"] });
  },
});

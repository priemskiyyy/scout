import { index, Scout } from "@priemskiyyy/scout";
import type { StandardSchema } from "@priemskiyyy/scout";
import { MongoClient } from "mongodb";
import { setTimeout } from "node:timers/promises";
import { afterAll, beforeAll, expect, test } from "vitest";

import { mongodb } from "src/mongodb";

type Label = { id: string; label: string };

const LabelSchema: StandardSchema<Label> = {
  "~standard": {
    version: 1,
    vendor: "scout-test",
    validate: (value) => ({ value: JSON.parse(JSON.stringify(value)) }),
  },
};

const client = new MongoClient(
  process.env["MONGODB_URL"] ??
    "mongodb://localhost:27017/?directConnection=true",
);

const collection = client.db("shop").collection<Label>("cut");

// One value that is kept whole, and longer ones that begin alike.
const LABELS: readonly string[] = ["x", "é"].flatMap((letter) =>
  [8189, 8190, 8191, 8192, 9000].map((count) => letter.repeat(count)),
);

const labels = new Scout({
  indexes: {
    labels: index({
      schema: LabelSchema,
      id: ({ id }) => id,
      searchable: ["id"],
      filterable: ["label"],
    }),
  },
  adapters: { labels: mongodb({ collection, tokens: ["label"] }) },
}).index("labels");

const countVisible = async () => {
  try {
    return (await labels.search("").execute()).hits.length;
  } catch {
    // The index is still being built.
    return 0;
  }
};

beforeAll(async () => {
  await client.connect();
  await collection.insertMany(
    LABELS.map((label, id) => ({ id: String(id), label })),
  );
  await collection.createSearchIndex({
    name: "default",
    definition: {
      mappings: {
        dynamic: false,
        fields: { id: { type: "string" }, label: { type: "token" } },
      },
    },
  });

  while ((await countVisible()) < LABELS.length) {
    await setTimeout(500);
  }
});

afterAll(async () => {
  await collection.drop();
  await client.close();
});

test("a string is found and hidden exactly, or refused where MongoDB cuts it", async () => {
  for (const [position, label] of LABELS.entries()) {
    const search = labels.search("");
    const hidden = search.where((document) => document.label.neq(label));

    if (position % 5 > 0) {
      await expect(hidden.execute()).rejects.toMatchObject({
        code: "unsupported-feature",
      });

      continue;
    }

    const found = await search
      .where((document) => document.label.eq(label))
      .execute();

    const others = await hidden.execute();

    expect(found.hits.map((hit) => hit.document.label)).toEqual([label]);
    expect(others.hits).toHaveLength(LABELS.length - 1);
  }
});

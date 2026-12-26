import { index, Scout } from "@priemskiyyy/scout";
import type { StandardSchema } from "@priemskiyyy/scout";
import { Meilisearch } from "meilisearch";
import { afterAll, beforeAll, expect, test } from "vitest";

import { meilisearch } from "src/meilisearch";

type Label = { id: string; label: string };

const LabelSchema: StandardSchema<Label> = {
  "~standard": {
    version: 1,
    vendor: "scout-test",
    validate: (value) => ({ value: JSON.parse(JSON.stringify(value)) }),
  },
};

const UID = "cut";

const client = new Meilisearch({
  host: process.env["MEILISEARCH_URL"] ?? "http://localhost:7700",
  apiKey: "scout-backend-test-master-key",
});

// Of each letter one value that is kept whole, and longer ones that begin alike.
const LABELS: readonly string[] = ["x", "É", "中"].flatMap((letter) => {
  const count = Math.floor(464 / (letter === "x" ? 1 : 3));

  return [0, 1, 2, 20].map((more) => letter.repeat(count + more));
});

const labels = new Scout({
  indexes: {
    labels: index({
      schema: LabelSchema,
      id: ({ id }) => id,
      searchable: ["label"],
      filterable: ["label"],
    }),
  },
  adapters: { labels: meilisearch({ index: client.index(UID) }) },
}).index("labels");

beforeAll(async () => {
  await client.createIndex(UID, { primaryKey: "id" }).waitTask();
  await client
    .index(UID)
    .updateSettings({ filterableAttributes: ["label"] })
    .waitTask();
  await client
    .index(UID)
    .addDocuments(LABELS.map((label, id) => ({ id: String(id), label })))
    .waitTask();
});

afterAll(async () => {
  await client.deleteIndex(UID).waitTask();
});

test("a string is found and hidden exactly, or refused where Meilisearch cuts it", async () => {
  for (const [position, label] of LABELS.entries()) {
    const search = labels.search("");
    const hidden = search.where((document) => document.label.neq(label));

    if (position % 4 > 0) {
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

// JavaScript trims U+FEFF, and Meilisearch counts and cuts it.
test("a string that only JavaScript trims is refused where Meilisearch cuts it", async () => {
  await expect(
    labels
      .search("")
      .where((document) =>
        document.label.neq(`${"\uFEFF".repeat(150)}${"a".repeat(300)}`),
      )
      .execute(),
  ).rejects.toMatchObject({ code: "unsupported-feature" });
});

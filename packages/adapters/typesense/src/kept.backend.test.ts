import { index, Scout, ScoutError } from "@priemskiyyy/scout";
import type { FilterExpression, StandardSchema } from "@priemskiyyy/scout";
import { typesense } from "src/typesense";
import { Client } from "typesense";
import { afterAll, beforeAll, expect, test } from "vitest";

// Of some values Typesense keeps no character, and then a comparison is empty.
// Which ones depends on the collection and on the field's locale.
type Label = { id: string; label: string; visible: boolean };

const LabelSchema: StandardSchema<Label> = {
  "~standard": {
    version: 1,
    vendor: "scout-test",
    validate: (value) => ({ value: JSON.parse(JSON.stringify(value)) }),
  },
};

const url = new URL(process.env["TYPESENSE_URL"] ?? "http://localhost:8108");

const connect = (apiKey: string) =>
  new Client({
    nodes: [
      {
        host: url.hostname,
        port: Number(url.port),
        protocol: url.protocol.replace(":", ""),
      },
    ],
    apiKey,
    connectionTimeoutSeconds: 10,
  });

const admin = connect("scout-backend-test");

const COLLECTIONS = {
  plain: {},
  dashes: { symbols_to_index: ["-"] },
  japanese: { locale: "ja" },
  german: { locale: "de" },
  chinese: { locale: "zh" },
};

const LABELS = ["b", "blue", "---", "é", "中文", "rot`wein"];

const getLabels = (collection: string, client: Client) =>
  new Scout({
    indexes: {
      labels: index({
        schema: LabelSchema,
        id: ({ id }) => id,
        searchable: ["label"],
        filterable: ["label", "visible"],
      }),
    },
    adapters: { labels: typesense({ client, collection }) },
  }).index("labels");

// The comparison that must hold stands first: that is where Typesense drops
// the second one without an error.
const without = (...values: string[]): FilterExpression => ({
  type: "and",
  expressions: [
    { type: "comparison", field: "visible", operator: "eq", value: true },
    { type: "comparison", field: "label", operator: "not-in", value: values },
  ],
});

const clients = { admin, scoped: admin };

beforeAll(async () => {
  for (const [name, { locale, ...settings }] of Object.entries<{
    locale?: string;
    symbols_to_index?: string[];
  }>(COLLECTIONS)) {
    await admin.collections().create({
      name,
      ...settings,
      fields: [
        {
          name: "label",
          type: "string",
          ...(locale === undefined ? {} : { locale }),
        },
        { name: "visible", type: "bool" },
      ],
    });

    await admin
      .collections(name)
      .documents()
      .import(
        LABELS.map((label, position) => ({
          id: String(position),
          label,
          visible: true,
        })),
        { action: "create" },
      );
  }

  const { value } = await admin.keys().create({
    description: "search only",
    actions: ["documents:search"],
    collections: ["*"],
  });

  clients.scoped = connect(
    admin
      .keys()
      .generateScopedSearchKey(value ?? "", { filter_by: "visible:=true" }),
  );
});

afterAll(async () => {
  for (const name of Object.keys(COLLECTIONS)) {
    await admin.collections(name).delete();
  }
});

test.each(["admin", "scoped"] satisfies (keyof typeof clients)[])(
  "the %s key cannot switch a list off with a value that is empty for Typesense",
  async (key) => {
    const find = async (
      collection: keyof typeof COLLECTIONS,
      filter: FilterExpression,
    ) => {
      const result = await getLabels(collection, clients[key])
        .search("")
        .where(() => filter)
        .execute();

      return result.hits.map((hit) => hit.document.label).sort();
    };

    const refusal = { code: "unsupported-feature" };

    await expect(find("plain", without("---", "b"))).rejects.toMatchObject(
      refusal,
    );
    await expect(find("japanese", without("é", "blue"))).rejects.toMatchObject(
      refusal,
    );
    await expect(find("chinese", without("\0a", "blue"))).rejects.toMatchObject(
      refusal,
    );
    await expect(
      find("plain", {
        type: "comparison",
        field: "label",
        operator: "eq",
        value: "***",
      }),
    ).rejects.toMatchObject(refusal);

    // The same values, where the collection or the field keeps them.
    expect(await find("dashes", without("---", "b"))).toEqual(
      ["blue", "é", "中文", "rot`wein"].sort(),
    );
    expect(await find("plain", without("é", "blue"))).not.toContain("é");
    expect(await find("japanese", without("中文"))).not.toContain("中文");
  },
);

test.each([
  "plain",
  "japanese",
  "german",
] satisfies (keyof typeof COLLECTIONS)[])(
  "a backtick in a %s value is compared as in the document",
  async (collection) => {
    const search = getLabels(collection, admin).search("");

    const found = await search
      .where((label) => label.label.eq("rot`wein"))
      .execute();

    const others = await search
      .where((label) => label.label.neq("rot`wein"))
      .execute();

    expect(found.hits.map((hit) => hit.document.label)).toEqual(["rot`wein"]);
    expect(others.hits).toHaveLength(LABELS.length - 1);
  },
);

// Of a word Typesense keeps 100 bytes. By a longer one the adapter finds and
// hides exactly, or refuses, in every collection.
test.each(["admin", "scoped"] satisfies (keyof typeof clients)[])(
  "the %s key cannot reach a document whose long value only begins alike",
  async (key) => {
    const long = "a".repeat(100);
    const address = `https://shop.test/${"summer-sale-".repeat(9)}`;
    const sentence = "日本語の長い文章".repeat(5);

    const alone = [`${"b".repeat(120)}1`, `${"語".repeat(40)}1`];
    const alike = [long, address, sentence].flatMap((s) => [`${s}1`, `${s}2`]);

    await admin
      .collections("plain")
      .documents()
      .import(
        [...alone, ...alike].map((label, position) => ({
          id: `long-${position}`,
          label,
          visible: true,
        })),
        { action: "upsert" },
      );

    const labels = getLabels("plain", clients[key])
      .search("")
      .page({ size: 100 });

    for (const value of alone) {
      const found = await labels
        .where((label) => label.label.eq(value))
        .execute();

      const others = await labels.where(() => without(value, "b")).execute();

      expect(found.hits.map((hit) => hit.document.label)).toEqual([value]);
      expect(others.hits.map((hit) => hit.document.label)).not.toContain(value);
      expect(others.hits.length).toBeGreaterThan(alike.length);
    }

    for (const value of alike) {
      for (const filter of [
        without(value, "b"),
        without("b", `${alone[0]}`, value),
      ]) {
        await expect(
          labels.where(() => filter).execute(),
        ).rejects.toMatchObject({ code: "unsupported-feature" });
      }
    }
  },
);

// A field in Japanese divides a value beside such a sign differently, alone and
// in a set. What the adapter asks and what it searches have to be the same.
test("a value on a field in Japanese is found and hidden exactly, or refused", async () => {
  const words = ["한국", "ไทย", "مرحبا", "é", "東京", "ab"];
  const signs = ["½", "²", "³", "㎢", "™", "ⅷ", "・", "ｶ"];

  const values = words.flatMap((word) =>
    signs.flatMap((sign) => [`${word}${sign}`, `${sign}${word}`]),
  );

  await admin
    .collections("japanese")
    .documents()
    .import(
      values.map((label, position) => ({
        id: `sign-${position}`,
        label,
        visible: false,
      })),
      { action: "create" },
    );

  const labels = getLabels("japanese", admin).search("").page({ size: 100 });

  const isExact = async (value: string) => {
    try {
      const found = await labels
        .where((label) => label.label.eq(value))
        .execute();

      const others = await labels
        .where((label) => label.label.neq(value))
        .where((label) => label.visible.eq(false))
        .execute();

      const isValue = (hit: { document: Label }) =>
        hit.document.label === value;

      return found.hits.some(isValue) && !others.hits.some(isValue);
    } catch (error) {
      return (
        error instanceof ScoutError && error.code === "unsupported-feature"
      );
    }
  };

  const wrong: string[] = [];

  for (const value of values) {
    if (!(await isExact(value))) {
      wrong.push(value);
    }
  }

  expect(wrong).toEqual([]);
});

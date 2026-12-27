import { Scout } from "@priemskiyyy/scout";
import type {
  AdapterSearchRequest,
  FilterExpression,
} from "@priemskiyyy/scout";
import type { TypesenseSearchClient } from "src/types/TypesenseSearchClient";
import type { TypesenseSearchOptions } from "src/types/TypesenseSearchOptions";
import { typesense } from "src/typesense";
import { createTypesenseFake, productIndex } from "src/typesense.fixture";
import type {
  TypesenseFakeOptions,
  TypesenseFakeProduct,
} from "src/typesense.fixture";
import { expect, test } from "vitest";

const setup = (options: TypesenseFakeOptions = {}) => {
  const fake = createTypesenseFake(options);

  const adapter = typesense({
    client: fake.client,
    collection: "products",
    profiles: { exact: { prefix: false } },
  });

  return { fake, adapter };
};

const getRequest = (
  overrides: Partial<AdapterSearchRequest<TypesenseSearchOptions>> = {},
): AdapterSearchRequest<TypesenseSearchOptions> => ({
  index: "products",
  query: "shoe",
  searchable: ["name", "brand", "tags"],
  profile: "default",
  sort: null,
  filter: null,
  facets: [],
  highlights: [],
  page: { current: 1, size: 10 },
  provider: null,
  ...overrides,
});

const search = async (
  overrides: Partial<AdapterSearchRequest<TypesenseSearchOptions>> = {},
  options: TypesenseFakeOptions = {},
) => {
  const { fake, adapter } = setup(options);

  const response = await adapter.search(getRequest(overrides), {
    signal: new AbortController().signal,
  });

  return { response, sent: fake.calls[0] };
};

const getScout = (options: TypesenseFakeOptions = {}) => {
  const { fake, adapter } = setup(options);

  const scout = new Scout({
    indexes: { products: productIndex },
    adapters: { products: adapter },
  });

  return { fake, products: scout.index("products") };
};

const getRejection = async (pending: Promise<unknown>) => {
  try {
    await pending;
  } catch (error) {
    return error;
  }

  throw new Error("The search answered.");
};

test("creating the adapter asks nothing of the client", () => {
  const client: TypesenseSearchClient = {
    collections: () => {
      throw new Error("The client was used.");
    },
  };

  expect(() => typesense({ client, collection: "products" })).not.toThrow();
});

test("a search reaches the collection with the profile's tuning", async () => {
  const { sent } = await search({ searchable: ["name"], profile: "exact" });

  expect(sent).toMatchObject({
    q: "shoe",
    query_by: "name",
    prefix: false,
    page: 1,
    per_page: 10,
  });
});

test("the signal reaches the client", async () => {
  const { fake, adapter } = setup();
  const controller = new AbortController();

  await adapter.search(getRequest(), { signal: controller.signal });

  expect(fake.signals[0]).toBe(controller.signal);
});

test.each([
  ["a page larger than Typesense returns", { page: { current: 1, size: 251 } }],
  [
    "a sort on more fields than Typesense orders by",
    {
      sort: {
        name: "everything",
        by: [
          { field: "a", direction: "asc" },
          { field: "b", direction: "asc" },
          { field: "c", direction: "asc" },
          { field: "d", direction: "asc" },
        ],
      },
    },
  ],
  [
    "a grouped search",
    { provider: Object.fromEntries([["group_by", "brand"]]) },
  ],
] satisfies [string, Partial<AdapterSearchRequest<TypesenseSearchOptions>>][])(
  "%s is refused before anything is sent",
  async (_what, overrides) => {
    const { fake, adapter } = setup();

    await expect(
      adapter.search(getRequest(overrides), {
        signal: new AbortController().signal,
      }),
    ).rejects.toMatchObject({ code: "unsupported-feature" });
    expect(fake.calls).toHaveLength(0);
  },
);

test("a grouped answer is refused rather than read as an empty page", async () => {
  const { adapter } = setup({
    respond: (response) => ({
      ...response,
      hits: [],
      grouped_hits: [{ group_key: ["Nimbus"], hits: response.hits }],
    }),
  });

  await expect(
    adapter.search(getRequest(), { signal: new AbortController().signal }),
  ).rejects.toMatchObject({ code: "unsupported-feature" });
});

test.each(["q", "filter_by", "sort_by", "per_page"])(
  "a provider option Scout writes, %s, is refused before anything is sent",
  async (key) => {
    const { fake, products } = getScout();

    await expect(
      products
        .search("shoe")
        .provider(Object.fromEntries([[key, "x"]]))
        .execute(),
    ).rejects.toMatchObject({
      code: "configuration",
      message: `provider.${key} is written by Scout from the search itself.`,
    });
    expect(fake.calls).toHaveLength(0);
  },
);

test("the engine's own time, the raw hits and the raw response are kept", async () => {
  const { response } = await search();

  expect(response.took).toBe(3);
  expect(response.hits[0]?.native).toHaveProperty("text_match");
  expect(response.native).toHaveProperty("out_of", 5);
});

test("the fingerprint is the collection", () => {
  expect(setup().adapter.fingerprint()).toBe("products");
});

// Typesense reports every facet value as a string. The adapter passes it on,
// and the core reads it as the type the index declared.
test("facet values come out as the types the index declared", async () => {
  const result = await getScout()
    .products.search("shoe")
    .facets("price", "inStock")
    .execute();

  expect(result.facets.price.values).toContainEqual({ value: 120, count: 1 });
  expect(result.facets.inStock.values).toContainEqual({
    value: true,
    count: 2,
  });
});

test("a failing client reaches the caller as a provider error keeping its cause", async () => {
  const cause = new Error("connection refused");

  const error = await getRejection(
    getScout({ fail: cause }).products.search("shoe").execute(),
  );

  expect(error).toMatchObject({ code: "provider", cause });
});

const HIDDEN: FilterExpression = {
  type: "and",
  expressions: [
    { type: "comparison", field: "inStock", operator: "eq", value: true },
    {
      type: "comparison",
      field: "brand",
      operator: "not-in",
      value: ["---", "Nimbus", "中文"],
    },
  ],
};

const EQUAL = "brand:=[`---`,`中文`]";
const EVERYTHING = `(${EQUAL} || brand:!=[\`---\`,\`中文\`])`;

test("a value without a plain letter or digit is asked about, beside the search", async () => {
  const { fake, adapter } = setup();
  const { signal } = new AbortController();

  await adapter.search(getRequest({ filter: HIDDEN }), { signal });

  expect(fake.calls).toHaveLength(2);
  expect(fake.calls[1]).toEqual({
    q: "*",
    query_by: "name,brand,tags",
    per_page: 0,
    filter_by: EQUAL,
  });
  expect(fake.signals).toEqual([signal, signal]);
});

// The second question has to collect every document, so it is asked only then.
test("a value that no document has is searched, and not refused", async () => {
  const { fake, adapter } = setup({
    respond: (response, parameters) => {
      if (parameters.filter_by === EQUAL) {
        return { ...response, found: 0 };
      }

      return response;
    },
  });

  await adapter.search(getRequest({ filter: HIDDEN }), {
    signal: new AbortController().signal,
  });

  expect(fake.calls.slice(1).map((call) => call.filter_by)).toEqual([
    EQUAL,
    EVERYTHING,
  ]);
});

test("a letter after the end that Typesense may see in a value is no answer", async () => {
  const { fake, adapter } = setup();

  await adapter.search(
    getRequest({
      filter: {
        type: "comparison",
        field: "brand",
        operator: "neq",
        value: "\0Nimbus",
      },
    }),
    { signal: new AbortController().signal },
  );

  expect(fake.calls).toHaveLength(2);
});

test("a value with a plain letter or digit costs no other request", async () => {
  const { fake, adapter } = setup();

  await adapter.search(
    getRequest({
      filter: {
        type: "comparison",
        field: "brand",
        operator: "in",
        value: ["Nimbus", "a---", "3 中文"],
      },
    }),
    { signal: new AbortController().signal },
  );

  expect(fake.calls).toHaveLength(1);
});

// Alone, the server says so. Behind a scoped key it drops the comparison in
// silence, and then finds nothing where a probe has to find everything.
test.each<[string, TypesenseFakeOptions]>([
  [
    "with an error",
    {
      respond: (response, parameters) => {
        if (parameters.filter_by === EQUAL) {
          throw new Error(
            "Request failed with HTTP code 400 | Server said: Error with filter field `brand`: Filter value cannot be empty.",
          );
        }

        return response;
      },
    },
  ],
  [
    "in silence",
    {
      respond: (response, parameters) => {
        if ([EQUAL, EVERYTHING].includes(parameters.filter_by ?? "")) {
          return { ...response, found: 0 };
        }

        return response;
      },
    },
  ],
])("a value that Typesense drops %s is refused", async (_how, options) => {
  const { adapter } = setup(options);

  await expect(
    adapter.search(getRequest({ filter: HIDDEN }), {
      signal: new AbortController().signal,
    }),
  ).rejects.toMatchObject({
    code: "unsupported-feature",
    message: expect.stringContaining("brand"),
  });
});

test("a collection that shows no document at all is searched, and not refused", async () => {
  const { adapter } = setup({ documents: [] });

  const response = await adapter.search(getRequest({ filter: HIDDEN }), {
    signal: new AbortController().signal,
  });

  expect(response.hits).toEqual([]);
});

test("a server that is gone gets one request for the search and one for each field", async () => {
  const { fake, products } = getScout({ fail: new Error("connect refused") });

  await expect(
    products
      .search("shoe")
      .where(() => HIDDEN)
      .execute(),
  ).rejects.toMatchObject({ code: "provider" });
  expect(fake.calls).toHaveLength(2);
});

// Typesense compares 100 bytes of a word. The fake answers every question with
// all of its documents, so they are what a comparison by the long value found.
const LONG = "a".repeat(98);

const createFound = (...tags: string[][]): TypesenseFakeProduct[] =>
  tags.map((values, position) => ({
    id: String(position),
    name: "Shoe",
    brand: "Nimbus",
    price: 1,
    inStock: true,
    tags: values,
  }));

const getTagged = (...values: string[]): FilterExpression => ({
  type: "and",
  expressions: [
    { type: "comparison", field: "tags", operator: "not-in", value: values },
    { type: "comparison", field: "brand", operator: "eq", value: "Nimbus" },
  ],
});

test("a value with a long word is asked about, and searched when Typesense finds only the value itself", async () => {
  const { fake, adapter } = setup({
    documents: createFound(["red", `${LONG}-1 b`], [`${LONG}-1 b`]),
  });

  const { signal } = new AbortController();

  await adapter.search(
    getRequest({ filter: getTagged("red", `${LONG}-1 b`) }),
    { signal },
  );

  expect(fake.calls).toHaveLength(2);
  expect(fake.calls[1]).toEqual({
    q: "*",
    query_by: "name,brand,tags",
    per_page: 250,
    include_fields: "tags",
    filter_by: `tags:=[\`${LONG}-1 b\`]`,
  });
  expect(fake.signals).toEqual([signal, signal]);
});

test.each<[string, TypesenseFakeOptions]>([
  [
    "another value that begins alike",
    { documents: createFound([`${LONG}-1`], [`${LONG}-2`]) },
  ],
  [
    "more documents than it shows",
    {
      documents: Array.from({ length: 251 }, () =>
        createFound([`${LONG}-1`]),
      ).flat(),
    },
  ],
  [
    "perhaps more, because it stopped early",
    {
      documents: createFound([`${LONG}-1`]),
      respond: (response) => ({ ...response, search_cutoff: true }),
    },
  ],
])(
  "a long word by which Typesense finds %s is refused",
  async (_what, options) => {
    const { products } = getScout(options);

    await expect(
      products
        .search("")
        .where(() => getTagged(`${LONG}-1`))
        .execute(),
    ).rejects.toMatchObject({
      code: "unsupported-feature",
      message: expect.stringContaining("tags"),
    });
  },
);

// Typesense ignores the case of every value, a long one as well as a short one.
test("a long value that only differs in its case is no other value", async () => {
  const { products } = getScout({
    documents: createFound([`${LONG}-A`], [`${LONG}-a`]),
  });

  const result = await products
    .search("")
    .where(() => getTagged(`${LONG}-a`))
    .execute();

  expect(result.hits).toHaveLength(2);
});

test.each([
  `3 ${"ж".repeat(50)}`,
  `3 ${"語".repeat(34)}`,
  `3 ${"é".repeat(34)}`,
])("a word counts in bytes: %s", async (value) => {
  const { fake, adapter } = setup({ documents: createFound([value]) });

  await adapter.search(getRequest({ filter: getTagged(value) }), {
    signal: new AbortController().signal,
  });

  expect(fake.calls).toHaveLength(2);
});

test("a long value of short words costs no other request", async () => {
  const { fake, adapter } = setup();

  await adapter.search(
    getRequest({ filter: getTagged("a lot of short words ".repeat(20), LONG) }),
    { signal: new AbortController().signal },
  );

  expect(fake.calls).toHaveLength(1);
});

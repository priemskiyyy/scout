import { runInNewContext } from "node:vm";
import { createTestScout } from "src/utils/internal/testScout.fixture";
import { expect, test } from "vitest";

test("the builder is immutable, so a stored search never changes", async () => {
  const { mock, products } = createTestScout();
  const base = products.search("shoe").page({ size: 10 });
  const narrowed = base.where((fields) => fields.brand.eq("Nike"));

  await base.execute();
  await narrowed.execute();

  expect(mock.requests[0]?.request.filter).toBeNull();
  expect(mock.requests[1]?.request.filter).toEqual({
    type: "comparison",
    field: "brand",
    operator: "eq",
    value: "Nike",
  });
});

test("mutating caller-owned provider options cannot change a stored search", async () => {
  const { mock, products } = createTestScout();
  const options = { ranking: { fields: ["name"] } };
  const search = products.search("shoe").provider(options);
  const key = search.key();

  options.ranking.fields.push("price");

  expect(search.key()).toEqual(key);
  await search.execute();
  expect(mock.requests[0]?.request.provider).toEqual({
    ranking: { fields: ["name"] },
  });
});

test("provider options of another realm are the same options, and are copied too", async () => {
  const { mock, products } = createTestScout();
  const source = '({ ranking: { fields: ["name"] }, since: new Date(0) })';
  const options: Record<string, unknown> = runInNewContext(source);
  const search = products.search("shoe").provider(options);
  const own = { ranking: { fields: ["name"] }, since: new Date(0) };

  runInNewContext('options.ranking.fields.push("price")', { options });
  runInNewContext("options.since.setTime(1)", { options });

  expect(search.key()).toEqual(products.search("shoe").provider(own).key());
  await search.execute();
  expect(mock.requests[0]?.request.provider).toEqual(own);
});

test("a class instance of another realm is no plain data", () => {
  const { products } = createTestScout();

  const options: Record<string, unknown> = runInNewContext(
    "({ shoe: new (class Shoe {})() })",
  );

  expect(() => products.search("shoe").provider(options).key()).toThrowError(
    "provider.shoe is an instance of Shoe",
  );
});

test("mutating a filter operand cannot change a stored search", async () => {
  const { mock, products } = createTestScout();
  const brands = ["Nike"];

  const search = products
    .search("shoe")
    .where((fields) => fields.brand.in(brands));

  const key = search.key();

  brands.push("Adidas");

  expect(search.key()).toEqual(key);
  await search.execute();
  expect(mock.requests[0]?.request.filter).toMatchObject({ value: ["Nike"] });
});

test("a page call keeps what it leaves out", async () => {
  const { mock, products } = createTestScout();

  await products
    .search("shoe")
    .page({ size: 5 })
    .page({ current: 3 })
    .execute();

  expect(mock.requests[0]?.request.page).toEqual({ current: 3, size: 5 });
});

// Scout pages are one-based, so these are programming mistakes. Unchecked, an
// adapter over a zero-based engine turns page 0 into page -1.
test("a page or page size that cannot mean anything is refused at the call site", () => {
  const { products } = createTestScout();
  const search = products.search("shoe");

  for (const value of [0, -1, 1.5, Number.NaN]) {
    expect(() => search.page({ current: value })).toThrowError(
      expect.objectContaining({ code: "configuration" }),
    );
    expect(() => search.page({ size: value })).toThrowError(
      expect.objectContaining({ code: "configuration" }),
    );
  }
});

// Every engine answers a reversed range with nothing and no error, so the
// mistake reads as "nothing matched" and nothing says why.
test("a between with its bounds the wrong way round is refused", () => {
  const { products } = createTestScout();
  const search = products.search("shoe");

  expect(() =>
    search.where((fields) => fields.price.between(300, 50)),
  ).toThrowError(expect.objectContaining({ code: "configuration" }));
  expect(() =>
    search.where((fields) => fields.price.between(50, 300)),
  ).not.toThrow();
});

// The identity leaves an undefined member out. An adapter spreads the options
// over a profile, where the same member would switch off the profile's own.
test("a provider option set to undefined never reaches the adapter", async () => {
  const { mock, products } = createTestScout();
  const search = products.search("shoe");

  const unset = search.provider({
    boost: 2,
    strategy: undefined,
    ranking: { typos: undefined },
  });

  await unset.execute();

  expect(mock.requests[0]?.request.provider).toStrictEqual({
    boost: 2,
    ranking: {},
  });
  expect(unset.key()).toEqual(search.provider({ boost: 2, ranking: {} }).key());
});

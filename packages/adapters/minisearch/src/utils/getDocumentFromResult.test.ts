import MiniSearch from "minisearch";
import { expect, test } from "vitest";

import {
  createProductIndex,
  PRODUCTS,
  resolveProduct,
} from "src/minisearch.fixture";
import { getDocumentFromResult } from "src/utils/getDocumentFromResult";

const getResult = (options: { storeFields?: readonly string[] } = {}) => {
  const [result] = createProductIndex(options).search("running");

  if (result === undefined) {
    throw new Error("The corpus has no running shoe.");
  }

  return result;
};

test("stored fields and the id are the document when every schema field is stored", () => {
  expect(
    getDocumentFromResult(createProductIndex(), getResult(), undefined),
  ).toEqual(PRODUCTS[0]);
});

test("a resolver builds the document from the id and the stored subset", () => {
  const seen: unknown[] = [];

  const document = getDocumentFromResult(
    createProductIndex(),
    getResult({ storeFields: ["title"] }),
    (id, stored) => {
      seen.push({ id, stored });

      return resolveProduct(id);
    },
  );

  expect(document).toEqual(PRODUCTS[0]);
  expect(seen).toEqual([{ id: "p1", stored: { title: "Running shoe" } }]);
});

test("an instance that stores nothing and has no resolver says so itself", () => {
  expect(() =>
    getDocumentFromResult(
      createProductIndex(),
      getResult({ storeFields: [] }),
      undefined,
    ),
  ).toThrowError(
    expect.objectContaining({
      code: "configuration",
      message:
        "MiniSearch stored no fields for document p1. A result carries only the fields in storeFields, so list every schema field there or pass resolve to build the document.",
    }),
  );
});

test("a stored id that belongs to another document brings nothing of it along", () => {
  const index = new MiniSearch({
    idField: "sku",
    fields: ["name"],
    storeFields: ["id", "name", "score"],
  });

  index.addAll([
    { sku: "x", id: "y", name: "first", score: 1 },
    { sku: "y", id: "z", name: "second", score: 2 },
  ]);

  const [result] = index.search("first");

  if (result === undefined) {
    throw new Error("The index holds a first document.");
  }

  expect(getDocumentFromResult(index, result, undefined)).toEqual({
    id: "y",
    name: "first",
  });
});

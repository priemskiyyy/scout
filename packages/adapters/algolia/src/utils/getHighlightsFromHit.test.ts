import { createHighlightMarkers } from "@priemskiyyy/scout/adapter";
import { expect, test } from "vitest";

import type { AlgoliaHit } from "src/types/AlgoliaHit";

import { getHighlightsFromHit } from "src/utils/getHighlightsFromHit";

const MARKERS = createHighlightMarkers();

test("every requested field is present, and one Algolia did not highlight is empty", () => {
  const hit: AlgoliaHit = {
    objectID: "1",
    _highlightResult: {
      title: {
        value: `${MARKERS.open}shoe${MARKERS.close}`,
        matchLevel: "full",
        matchedWords: ["shoe"],
      },
      brand: { value: "acme", matchLevel: "none", matchedWords: [] },
    },
  };

  expect(getHighlightsFromHit(hit, ["title", "summary"], MARKERS)).toEqual({
    title: [
      {
        path: ["title"],
        truncated: false,
        parts: [{ text: "shoe", matched: true }],
      },
    ],
    summary: [],
  });
});

test("a document that contains markup cannot forge a highlight", () => {
  const hit: AlgoliaHit = {
    objectID: "1",
    _highlightResult: {
      title: {
        value: `Lamp with <em>${MARKERS.open}markup${MARKERS.close}</em> inside`,
        matchLevel: "full",
        matchedWords: ["markup"],
      },
    },
  };

  expect(
    getHighlightsFromHit(hit, ["title"], MARKERS).title?.[0]?.parts,
  ).toEqual([
    { text: "Lamp with <em>", matched: false },
    { text: "markup", matched: true },
    { text: "</em> inside", matched: false },
  ]);
});

test("a hit Algolia highlighted nothing on has no highlights", () => {
  expect(getHighlightsFromHit({ objectID: "1" }, ["title"], MARKERS)).toEqual(
    {},
  );
});

// `restrictHighlightAndSnippetArrays` answers with the matching elements only,
// and `replaceSynonymsInHighlight` with another word than the document's.
test("a highlight that does not fit the document claims neither a place nor to be whole", () => {
  const highlights = getHighlightsFromHit(
    {
      objectID: "1",
      tags: ["a", "b", "red boot"],
      name: "red house",
      _highlightResult: {
        tags: [
          {
            value: "red [open]boot[close]",
            matchLevel: "full",
            matchedWords: [],
          },
        ],
        name: {
          value: "red [open]home[close]",
          matchLevel: "full",
          matchedWords: [],
        },
      },
    },
    ["tags", "name"],
    { open: "[open]", close: "[close]" },
  );

  expect(highlights.tags?.[0]).toMatchObject({ path: ["tags"] });
  expect(highlights.name?.[0]).toMatchObject({ truncated: "unknown" });
});

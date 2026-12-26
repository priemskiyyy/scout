import type {
  HighlightFragment,
  HighlightMarkers,
  HighlightPart,
} from "@priemskiyyy/scout";
import { splitHighlight } from "@priemskiyyy/scout/adapter";
import type { AlgoliaHighlightResult } from "src/types/AlgoliaHighlightResult";
import type { AlgoliaHighlightResultOption } from "src/types/AlgoliaHighlightResultOption";

// A nested attribute can be named `value`, so neither `in` nor the index
// signature tells an object apart from a value. A string `value` does: the
// nested attribute is itself a result, never a string.
const isHighlightOption = (
  node: Exclude<AlgoliaHighlightResult, AlgoliaHighlightResult[]>,
): node is AlgoliaHighlightResultOption => typeof node.value === "string";

const getMember = (source: unknown, key: string | number): unknown => {
  if (typeof source !== "object" || source === null) {
    return undefined;
  }

  return Object.getOwnPropertyDescriptor(source, key)?.value;
};

// `restrictHighlightAndSnippetArrays` answers with the matching elements only,
// and then a position says nothing about the document.
const isWholeArray = (source: unknown, length: number) =>
  !Array.isArray(source) || source.length === length;

// `_highlightResult` carries the whole value. Truncating is what
// `_snippetResult` does, and the adapter never asks for it. Only
// `replaceSynonymsInHighlight` puts another word there.
const getTruncated = (
  source: unknown,
  parts: readonly HighlightPart[],
): false | "unknown" => {
  if (source === undefined) {
    return false;
  }

  const isReadable =
    typeof source === "string" ||
    typeof source === "number" ||
    typeof source === "boolean";

  if (
    isReadable &&
    String(source) === parts.map((part) => part.text).join("")
  ) {
    return false;
  }

  return "unknown";
};

/**
 * The fragments of one `_highlightResult` node. Algolia shapes an attribute
 * as a value, a nested object or an array, so the walk records where in the
 * document each value sits. `source` is the document's own value there.
 *
 * @example
 * ```ts
 * getHighlightFragmentsFromResult(hit._highlightResult?.title, ["title"], markers, hit.title);
 * ```
 */
export const getHighlightFragmentsFromResult = (
  node: AlgoliaHighlightResult | undefined,
  path: readonly (string | number)[],
  markers: HighlightMarkers,
  source: unknown,
): readonly HighlightFragment[] => {
  if (node === undefined) {
    return [];
  }

  if (Array.isArray(node)) {
    if (!isWholeArray(source, node.length)) {
      return node.flatMap((element) =>
        getHighlightFragmentsFromResult(element, path, markers, undefined),
      );
    }

    return node.flatMap((element, position) =>
      getHighlightFragmentsFromResult(
        element,
        [...path, position],
        markers,
        getMember(source, position),
      ),
    );
  }

  if (isHighlightOption(node)) {
    const parts = splitHighlight(node.value, markers);

    return [{ path, parts, truncated: getTruncated(source, parts) }];
  }

  return Object.entries(node).flatMap(([key, child]) =>
    getHighlightFragmentsFromResult(
      child,
      [...path, key],
      markers,
      getMember(source, key),
    ),
  );
};

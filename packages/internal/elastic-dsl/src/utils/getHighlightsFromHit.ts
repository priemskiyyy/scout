import { splitHighlight } from "@priemskiyyy/scout/adapter";
import type {
  HighlightFragment,
  HighlightMarkers,
  HighlightPart,
} from "@priemskiyyy/scout";

import type { ElasticHit } from "src/types/ElasticHit";

// `number_of_fragments: 0` answers with each value that matched whole, one
// fragment per value, so only a string field's fragment can be the whole field.
// OpenSearch still cuts the spaces around it, so the two are compared.
const getTruncated = (
  source: unknown,
  field: string,
  parts: readonly HighlightPart[],
): boolean | "unknown" => {
  if (typeof source !== "object" || source === null) {
    return "unknown";
  }

  const value: unknown = Object.getOwnPropertyDescriptor(source, field)?.value;

  if (value === parts.map((part) => part.text).join("")) {
    return false;
  }

  return "unknown";
};

/**
 * The fragments of every requested field the engine highlighted on one hit,
 * split on the markers this search asked for. A field it left out is filled
 * in by the core.
 *
 * @example
 * ```ts
 * getHighlightsFromHit(hit, ["name"], markers); // { name: [...] }
 * ```
 */
export const getHighlightsFromHit = (
  hit: ElasticHit,
  requested: readonly string[],
  markers: HighlightMarkers,
): Readonly<Record<string, readonly HighlightFragment[]>> => {
  const highlights: Record<string, readonly HighlightFragment[]> = {};

  for (const [field, values] of Object.entries(hit.highlight ?? {})) {
    if (!requested.includes(field)) {
      continue;
    }

    highlights[field] = values.map((value) => {
      const parts = splitHighlight(value, markers);

      return {
        path: [field],
        parts,
        truncated: getTruncated(hit._source, field, parts),
      };
    });
  }

  return highlights;
};

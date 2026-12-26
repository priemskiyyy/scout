import type { AdapterFacet } from "@priemskiyyy/scout";
import type { TypesenseFacetCounts } from "src/types/TypesenseFacetCounts";
import type { TypesenseSearchResponse } from "src/types/TypesenseSearchResponse";

// Typesense lists that many values, unless the search asks for more.
const DEFAULT_MAX_FACET_VALUES = 10;

const getExhaustive = (
  { sampled, stats, counts }: TypesenseFacetCounts,
  limit: number,
): boolean | "unknown" => {
  // Its own count can stop at the limit too, so only a higher one says much.
  if (sampled || (stats?.total_values ?? 0) > counts.length) {
    return false;
  }

  if (counts.length >= limit) {
    return "unknown";
  }

  return true;
};

/**
 * Every facet one response counted, keyed by field. Typesense reports each
 * value as a string, and the core decodes it to the type the index declared.
 * A list as long as `limit`, the `max_facet_values` of the search, may be cut.
 *
 * @example
 * ```ts
 * getFacetsFromResponse(response).brand?.values; // [{ value: "Acme", count: 12 }]
 * ```
 */
export const getFacetsFromResponse = (
  response: TypesenseSearchResponse,
  limit = DEFAULT_MAX_FACET_VALUES,
): Readonly<Record<string, AdapterFacet>> => {
  const facets: Record<string, AdapterFacet> = {};

  for (const counts of response.facet_counts ?? []) {
    facets[String(counts.field_name)] = {
      values: counts.counts.map(({ value, count }) => ({ value, count })),
      exhaustive: getExhaustive(counts, limit),
      native: counts,
    };
  }

  return facets;
};

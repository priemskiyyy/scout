import { ScoutError } from "@priemskiyyy/scout";
import { createHighlightMarkers } from "@priemskiyyy/scout/adapter";
import type { TypesenseAdapterOptions } from "src/types/TypesenseAdapterOptions";
import type { TypesenseSearchAdapter } from "src/types/TypesenseSearchAdapter";
import type { TypesenseSearchParameters } from "src/types/TypesenseSearchParameters";
import { assertLongValuesAreExact } from "src/utils/assertLongValuesAreExact";
import { assertValuesAreKept } from "src/utils/assertValuesAreKept";
import { MAX_PAGE_SIZE } from "src/utils/constants/limits";
import { RESERVED_OPTIONS } from "src/utils/constants/parameters";
import { getFacetsFromResponse } from "src/utils/getFacetsFromResponse";
import { getHitsFromResponse } from "src/utils/getHitsFromResponse";
import { getLongValuesFromFilter } from "src/utils/getLongValuesFromFilter";
import { getProbesFromFilter } from "src/utils/getProbesFromFilter";
import { getSearchParameters } from "src/utils/getSearchParameters";
import { getTotalEntriesCountFromResponse } from "src/utils/getTotalEntriesCountFromResponse";

/**
 * Searches one Typesense collection through a client the application owns.
 *
 * @example
 * ```ts
 * const adapter = typesense({
 *   client: new Typesense.SearchClient({ nodes, apiKey: searchOnlyKey }),
 *   collection: "products",
 *   profiles: { exact: { prefix: false } },
 * });
 * ```
 */
export const typesense = ({
  client,
  collection,
  profiles,
}: TypesenseAdapterOptions): TypesenseSearchAdapter => ({
  name: "typesense",
  native: client,
  // The collection decides the results without being part of the request. An
  // API key never appears here, because the fingerprint reaches cache keys.
  fingerprint: () => collection,
  profiles,
  reservedOptions: RESERVED_OPTIONS,
  search: async (request, { signal }) => {
    if (request.page.size > MAX_PAGE_SIZE) {
      throw new ScoutError({
        code: "unsupported-feature",
        message: `Typesense returns at most ${MAX_PAGE_SIZE} hits a page.`,
      });
    }

    if (
      request.provider !== null &&
      Object.hasOwn(request.provider, "group_by")
    ) {
      throw new ScoutError({
        code: "unsupported-feature",
        message:
          "Typesense answers a grouped search with grouped_hits, a result " +
          "shape Scout does not map. Reach the client through the index's " +
          "native handle for one.",
      });
    }

    // Made for this search, so no document can be written to contain them.
    const markers = createHighlightMarkers();

    const documents = client.collections(collection).documents();
    const options = { abortSignal: signal };

    const parameters = getSearchParameters(
      request,
      profiles?.[request.profile],
      markers,
    );

    const probes =
      request.filter === null ? [] : getProbesFromFilter(request.filter);

    const longValues =
      request.filter === null ? [] : getLongValuesFromFilter(request.filter);

    const answering = documents.search(parameters, options);

    const ask = (question: TypesenseSearchParameters) =>
      documents.search(
        {
          q: "*",
          query_by: request.searchable.join(","),
          per_page: 0,
          ...question,
        },
        options,
      );

    // They run beside the search, so that nobody waits longer for it. When one
    // refuses it, the answer is dropped, and so is its failure.
    if (probes.length > 0 || longValues.length > 0) {
      answering.catch(() => {
        // Whoever awaits it below is told. A refused search never gets there.
      });

      await Promise.all([
        ...probes.map((probe) => assertValuesAreKept(probe, ask)),
        ...longValues.map((values) => assertLongValuesAreExact(values, ask)),
      ]);
    }

    const response = await answering;

    // A preset can turn grouping on without the search asking for it.
    if (response.grouped_hits !== undefined) {
      throw new ScoutError({
        code: "unsupported-feature",
        message:
          "Typesense answered with grouped_hits, so a preset turned grouping " +
          "on. Scout does not map a grouped result.",
      });
    }

    return {
      hits: getHitsFromResponse(response, request.highlights, markers),
      total: getTotalEntriesCountFromResponse(response),
      facets: getFacetsFromResponse(
        response,
        request.provider?.max_facet_values,
      ),
      took: response.search_time_ms ?? null,
      native: response,
    };
  },
});

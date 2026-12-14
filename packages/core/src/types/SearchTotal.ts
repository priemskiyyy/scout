import type { SearchTotalScope } from "src/types/SearchTotalScope";

/**
 * How many documents matched, and how much the engine is guessing.
 *
 * `"exact"` is a full count. `"estimated"` is Algolia's `exhaustive.nbHits:
 * false` and Typesense's `search_cutoff: true`. `"lower-bound"` is a capped
 * count such as Meilisearch's `maxTotalHits`. `"unknown"` is an engine that
 * reported nothing. Scout never fabricates a count or a page total.
 *
 * @example
 * ```ts
 * const getLabel = (total: SearchTotal) => {
 *   if (total.accuracy === "unknown") {
 *     return "Many results";
 *   }
 *
 *   if (total.accuracy === "exact") {
 *     return `${total.value} results`;
 *   }
 *
 *   if (total.accuracy === "estimated") {
 *     return `About ${total.value} results`;
 *   }
 *
 *   if (total.accuracy === "lower-bound") {
 *     return `${total.value}+ results`;
 *   }
 *
 *   return assertNever(total.accuracy);
 * };
 * ```
 */
export type SearchTotal =
  | {
      readonly value: number;
      readonly accuracy: "exact" | "estimated" | "lower-bound";
      readonly scope: SearchTotalScope;
    }
  | {
      readonly accuracy: "unknown";
      readonly scope: SearchTotalScope | "unknown";
    };

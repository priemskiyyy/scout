/** Meilisearch's default `pagination.maxTotalHits`. */
export const DEFAULT_MAX_TOTAL_HITS = 1000;

// Meilisearch keeps 468 bytes of a filterable string, and fewer when the next
// character does not fit. From 465 on, a value can be the beginning of a longer
// one, which would then compare equal.
export const MAX_COMPARED_BYTES = 464;

/**
 * How many hits pages of one size can reach. The engine refuses a page that
 * ends past `max_result_window`, so only whole pages inside of it count, and
 * the core never offers a next page that the adapter would refuse.
 *
 * @example
 * ```ts
 * getRetrievableFromWindow(10_000, 30); // 9990
 * ```
 */
export const getRetrievableFromWindow = (window: number, size: number) =>
  window - (window % size);

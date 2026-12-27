import type { AdapterSearchRequest } from "src/types/AdapterSearchRequest";
import type { AdapterSearchResponse } from "src/types/AdapterSearchResponse";
import { assertFilterHoldsText } from "src/utils/internal/assertFilterHoldsText";
import type { IndexRuntime } from "src/utils/internal/IndexRuntime";
import {
  getEmptySearchResult,
  mapSearchResponse,
} from "src/utils/internal/mapSearchResponse";
import { resolveSearch } from "src/utils/internal/resolveSearch";
import type { SearchState } from "src/utils/internal/SearchState";
import { ScoutError } from "src/utils/ScoutError";

const getDisposedError = (index: string, cause?: unknown) =>
  new ScoutError({
    code: "disposed",
    message: `The Scout serving ${index} was disposed.`,
    cause,
  });

const getAbortedError = (index: string, reason: unknown) =>
  new ScoutError({
    code: "aborted",
    message: `The search of ${index} was aborted.`,
    cause: reason,
  });

// What nobody may see any more. Disposal wins, because it is the account that
// changed, and an abort is only one search.
const assertIsWanted = (
  { closed, name }: IndexRuntime,
  caller: AbortSignal,
  cause?: unknown,
) => {
  if (closed.aborted) {
    throw getDisposedError(name, cause);
  }

  if (caller.aborted) {
    throw getAbortedError(name, caller.reason);
  }
};

// An engine may ignore cancellation forever, so the caller's promise settles
// on abort or disposal whatever the adapter does, and a late failure is still
// observed by the race.
const callAdapter = async (
  runtime: IndexRuntime,
  request: AdapterSearchRequest<unknown>,
  caller: AbortSignal,
): Promise<AdapterSearchResponse<unknown, unknown>> => {
  const { adapter, closed, name } = runtime;
  const controller = new AbortController();
  const handleAbort = () => controller.abort(caller.reason);
  const handleClose = () => controller.abort(closed.reason);

  caller.addEventListener("abort", handleAbort, { once: true });
  closed.addEventListener("abort", handleClose, { once: true });

  const cancelled = new Promise<never>((_resolve, reject) => {
    controller.signal.addEventListener(
      "abort",
      () => reject(controller.signal.reason),
      { once: true },
    );
  });

  // An adapter that throws at once never gets to the race, which would observe
  // the rejection.
  cancelled.catch(() => undefined);

  try {
    const response = await Promise.race([
      adapter.search(request, { signal: controller.signal }),
      cancelled,
    ]);

    assertIsWanted(runtime, caller);

    return response;
  } catch (error) {
    assertIsWanted(runtime, caller, error);

    if (error instanceof ScoutError) {
      throw error;
    }

    throw new ScoutError({
      code: "provider",
      message: `The ${adapter.name} search of ${name} failed.`,
      cause: error,
    });
  } finally {
    caller.removeEventListener("abort", handleAbort);
    closed.removeEventListener("abort", handleClose);
  }
};

// An answer of the wrong shape is a failure of the engine like any other.
const getResult = (
  runtime: IndexRuntime,
  answer: Omit<Parameters<typeof mapSearchResponse>[0], "runtime">,
) => {
  try {
    return mapSearchResponse({ runtime, ...answer });
  } catch (error) {
    if (error instanceof ScoutError) {
      throw error;
    }

    throw new ScoutError({
      code: "provider",
      message: `The ${runtime.adapter.name} answer for ${runtime.name} could not be read.`,
      cause: error,
    });
  }
};

/**
 * Resolves a search, answers a contradiction without the engine, and
 * otherwise dispatches it and maps the answer.
 */
export const executeSearch = async (
  runtime: IndexRuntime,
  state: SearchState,
  signal: AbortSignal | undefined,
) => {
  const caller = signal ?? new AbortController().signal;

  assertIsWanted(runtime, caller);

  const { request, filter } = resolveSearch(runtime, state);
  // A monotonic clock keeps wall-clock corrections out of elapsed time.
  const startedAt = performance.now();

  if (filter === false) {
    return getEmptySearchResult(request, performance.now() - startedAt);
  }

  if (request.filter !== null) {
    assertFilterHoldsText(request.filter);
  }

  const response = await callAdapter(runtime, request, caller);

  const result = getResult(runtime, {
    request,
    response,
    elapsed: performance.now() - startedAt,
  });

  // The answer took microtasks to get here, and the index's own `id` and
  // schema ran, so the search can have ended meanwhile.
  assertIsWanted(runtime, caller);

  return result;
};

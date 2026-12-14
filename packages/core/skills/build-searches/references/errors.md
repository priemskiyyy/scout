# Errors and recovery

Every failure Scout reports is a `ScoutError` with a `code` from a closed union, and an adapter failure it wraps keeps the original error on `cause`. Nothing in Scout returns an error value.

| Code                  | Raised when                                                               | Retry                                     |
| --------------------- | ------------------------------------------------------------------------- | ----------------------------------------- |
| `configuration`       | A mistake is visible without the engine, as listed below                  | No: fix the code                          |
| `unsupported-feature` | The adapter's engine cannot express part of the search                    | No: the same search is refused every time |
| `validation`          | A returned document failed the index schema under `validate: "error"`     | No: fix the schema or use `"skip"`        |
| `provider`            | The engine or its SDK failed, or returned a facet value of the wrong type | Yes, with backoff                         |
| `aborted`             | The signal passed to `execute({ signal })` fired                          | No: it was stopped on purpose             |
| `disposed`            | `scout.dispose()` ran before the search settled, or before it started     | No: build a new `Scout`                   |

A `configuration` error reports one of these:

- a sort with no fields;
- a missing or extra adapter;
- an undeclared index, sort, profile, facet, highlight or filter field;
- an invalid page;
- reversed `between` bounds;
- a reserved or non-plain provider option.

What each code carries:

- `unsupported-feature`: adapters refuse their known limits before sending. An HTTP backend's refusal, and a Typesense preset that turns on grouping, are refused after the request.
- `validation`: the schema's issues are on `cause`.
- `provider`: the original error is on `cause`. A facet value that is not of its declared type is named in the message.
- `aborted`: `cause` is the signal's reason, which is `undefined` on React Native.

## Where each one surfaces

- These throw synchronously:
  - `index()` and `new Scout()`;
  - `.page()`;
  - `.where()`, which runs its callback at once, so reversed `between` bounds throw there;
  - `key()`, which resolves the search, so an undeclared sort read from a URL throws there.
- `execute()` never throws synchronously. It rejects with every code, including the `configuration` errors that resolving the search finds.
- `queryOptions(search)` and `infiniteQueryOptions(search)` call `key()` while building the options. So they throw synchronously for any search that `key()` refuses.

## Handle by code

```ts
import { ScoutError } from "@priemskiyyy/scout";
import { scout } from "src/search";

export const loadFacets = async (text: string, signal: AbortSignal) => {
  try {
    const result = await scout
      .index("products")
      .search(text)
      .facets("brand")
      .execute({ signal });

    return result.facets.brand.values;
  } catch (error) {
    if (!(error instanceof ScoutError)) {
      throw error;
    }

    if (error.code === "unsupported-feature") {
      return [];
    }

    if (error.code === "aborted") {
      return [];
    }

    throw error;
  }
};
```

Every other code is rethrown on purpose, so the caller's error handling sees it unchanged.

Read `error.cause` for the engine's own message and stack on a `provider` error that wraps an adapter failure. Scout does not flatten it into `message`, which never carries a credential.

## Retry only provider failures

```ts
import { ScoutError } from "@priemskiyyy/scout";

export const shouldRetrySearch = (
  failureCount: number,
  error: ScoutError | Error,
) => {
  if (error instanceof ScoutError && error.code !== "provider") {
    return false;
  }

  return failureCount < 3;
};
```

This is TanStack Query's `retry` signature, whose error is an `Error` unless the application registers another type, so it can be passed as `retry: shouldRetrySearch`.

## A disposal during normal use

`disposed` outside a sign-out usually means something disposes the instance too eagerly, such as a React effect cleanup that runs on every render. Read scout-lifecycle for where a `Scout` is created and disposed.

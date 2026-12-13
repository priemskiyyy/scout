# Errors and recovery

Every failure Scout reports is a `ScoutError` with a `code` from a closed union, and an adapter failure it wraps keeps the original error on `cause`. Nothing in Scout returns an error value.

| Code                  | Raised when                                                                                                                                                                                                                                        | Retry?                                    |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `configuration`       | a mistake visible without the engine: a sort with no fields, a missing or extra adapter, an undeclared index, sort, profile, facet, highlight or filter field, an invalid page, reversed `between` bounds, a reserved or non-plain provider option | No: fix the code                          |
| `unsupported-feature` | the adapter's engine cannot express part of the search; adapters refuse their known limits before sending, while an HTTP backend's refusal and a Typesense preset that turns on grouping are refused after the request                             | No: the same search is refused every time |
| `validation`          | a returned document failed the index schema (with `validate: "error"`); the issues are on `cause`                                                                                                                                                  | No: fix the schema or use `"skip"`        |
| `provider`            | the engine or its SDK failed, with the original on `cause`, or returned a facet value that is not of its declared type, named in the message                                                                                                       | Yes, with backoff                         |
| `aborted`             | the signal passed to `execute({ signal })` fired; `cause` is the signal's reason (`undefined` on React Native)                                                                                                                                     | No: it was stopped on purpose             |
| `disposed`            | `scout.dispose()` ran before the search settled, or before it started                                                                                                                                                                              | No: build a new `Scout`                   |

## Where each one surfaces

- `index()`, `new Scout()`, `.page()`, `.where()` and `key()` throw synchronously: `.where()` runs its callback at once, so reversed `between` bounds throw there, and `key()` resolves the search, so an undeclared sort read from a URL throws there.
- `execute()` never throws synchronously; it rejects with every code, including the `configuration` errors that resolving the search finds.
- `queryOptions(search)` and `infiniteQueryOptions(search)` call `key()` while building the options, so they throw synchronously for a search `key()` would refuse.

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

Read `error.cause` for the engine's own message and stack on a `provider` error that wraps an adapter failure; Scout does not flatten it into `message`, which never carries a credential.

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

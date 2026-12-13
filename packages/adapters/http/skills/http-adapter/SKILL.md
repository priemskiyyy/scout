---
name: http-adapter
description: "Use when a Scout index is served by your own backend endpoint
  (@priemskiyyy/scout-http): http({ fingerprint, request }) with your own
  fetch or API client, passing the signal, reading the current auth token per
  request, validating an untrusted answer, typed provider options with
  http<TOptions>(), the ScoutWireResponse and refusal wire format, and
  writing the endpoint that receives the portable search: allow-lists,
  tenant from the session, honest totals and highlight parts."
metadata:
  purpose: "Teach how to put Scout in front of an endpoint you own: what the request function must do with the signal and credentials, what the backend must answer, and what the backend must not trust in the search it receives."
  type: sub-skill
  library: "@priemskiyyy/scout-http"
  library_version: "0.1.0"
sources:
  - src/http.ts
  - src/types/HttpAdapterOptions.ts
  - src/types/HttpRequest.ts
  - src/types/ScoutWireResponse.ts
  - src/types/ScoutWireRefusal.ts
  - src/utils/getFacetsFromResponse.ts
  - priemskiyyy/scout:docs/adapters.md
  - priemskiyyy/scout:docs/security.md
requires:
  - "@priemskiyyy/scout#declare-indexes"
---

# HTTP adapter

Read `@priemskiyyy/scout#declare-indexes` first: the index declaration still decides what a search can ask for and validates every document the endpoint returns.

`http()` takes one `request` function and owns only the wire format. Your client keeps the address, authentication, headers, retries and status handling; the adapter adds no fetch, no retry, no queue and no cache, and `native` is the `request` you passed.

## Setup

```ts
// src/search.ts
import { Scout } from "@priemskiyyy/scout";
import { http } from "@priemskiyyy/scout-http";
import type { ScoutWireResponse } from "@priemskiyyy/scout-http";
import { products } from "src/products";

export const createScout = (getToken: () => string) =>
  new Scout({
    indexes: { products },
    adapters: {
      products: http({
        fingerprint: "catalogue-api",
        request: async ({ search, signal }) => {
          const response = await fetch("https://api.example.com/search", {
            method: "POST",
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${getToken()}`,
            },
            body: JSON.stringify(search),
            signal,
          });

          if (!response.ok) {
            throw new Error(`The search endpoint answered ${response.status}.`);
          }

          const answer: ScoutWireResponse = await response.json();

          return answer;
        },
      }),
    },
  });
```

| `request` does                           | The caller gets                                      |
| ---------------------------------------- | ---------------------------------------------------- |
| resolves with a `ScoutWireResponse`      | the result, documents validated by the index schema  |
| resolves with `{ refusal: { message } }` | `ScoutError` `unsupported-feature` with that message |
| throws or rejects                        | `ScoutError` `provider`, your error on `cause`       |
| throws a `ScoutError`                    | that error unchanged                                 |
| is still running on abort or `dispose()` | `aborted` or `disposed` at once                      |

`search` is the resolved portable request (`index`, `query`, `searchable`, `profile`, `sort` as `{ name, by }` or `null`, the normalised `filter` or `null`, `facets`, `highlights`, `page`, `provider`), and `JSON.stringify(search)` is its wire form.

## Core Patterns

### Pass the signal and read credentials per request

`signal` aborts when TanStack Query supersedes a search or the `Scout` is disposed. Passed to `fetch`, it stops the request on the wire; left out, the caller still settles at once but the endpoint keeps working. Read the token inside `request` through a function, so a refreshed token is used on the next search. When the user or tenant changes, build a new `Scout` and `QueryClient` instead (`@priemskiyyy/scout#scout-lifecycle`): the token is not part of any query key.

### Validate an answer you do not vouch for

```ts
import { http } from "@priemskiyyy/scout-http";
import { z } from "zod";

const Answer = z.union([
  z.object({ refusal: z.object({ message: z.string() }) }),
  z.object({ hits: z.array(z.looseObject({ document: z.unknown() })) }),
]);

export const partnerSearch = http({
  fingerprint: "partner-catalogue",
  request: async ({ search, signal }) => {
    const response = await fetch("https://partner.example.com/search", {
      method: "POST",
      body: JSON.stringify(search),
      signal,
    });

    if (!response.ok) {
      throw new Error(`The partner endpoint answered ${response.status}.`);
    }

    return Answer.parse(await response.json());
  },
});
```

The adapter reads the answer as typed and checks nothing but documents. When the backend is not yours, parse the body inside `request`, extended with the `total`, `facets` and `took` that backend sends; a body the schema rejects becomes a `provider` error with the schema error on `cause`.

### Type provider options for parameters you invented

```ts
import { http } from "@priemskiyyy/scout-http";
import type { ScoutWireResponse } from "@priemskiyyy/scout-http";

type CatalogueOptions = { region: "eu" | "us" };

export const catalogue = http<CatalogueOptions>({
  fingerprint: "catalogue-api",
  request: async ({ search, signal }) => {
    const response = await fetch(
      `https://${search.provider?.region ?? "eu"}.api.example.com/search`,
      { method: "POST", body: JSON.stringify(search), signal },
    );

    const answer: ScoutWireResponse = await response.json();

    return answer;
  },
});
```

Without a type argument the provider options are `never`, so `.provider()` takes nothing. With one, `.provider({ region: "us" })` is typed, joins the query key and arrives as `search.provider`. Provider options are request parameters, never credentials.

### Answer in the wire format

The endpoint answers `{ hits, total?, facets?, took?, retrievable? }`; only `hits` is required. Each hit is `{ document, highlights? }` plus anything else (a score), which reaches `hit.native`. A `total` left out becomes `{ accuracy: "unknown", scope: "unknown" }`, a facet's `exhaustive` left out becomes `"unknown"`, missing `highlights` become none, and missing `took` becomes `null`. Facet values are sent as stored and decoded by the core to the declared type. `retrievable` says how far paging reaches when the backend stops before its total. Highlights are Scout fragments (`{ path, parts: [{ text, matched }], truncated }`), never markup: build them on the server with `createHighlightMarkers` and `splitHighlight` from `@priemskiyyy/scout/adapter`.

### Write the endpoint as a trust boundary

The endpoint receives the browser's search. Treat every field as untrusted: check `index`, `searchable`, filter fields, facets, highlights, sort fields and `page.size` against what the endpoint serves; take the tenant and permissions from the server's own session, never from `search.provider` or the filter; translate filter values as query parameters, never by string interpolation; refuse what it cannot serve with `{ refusal: { message } }`; and report the total the database admits. Then run `testSearchAdapter` from `@priemskiyyy/scout/testing` against a test instance with `evaluates: true` (see `@priemskiyyy/scout#write-adapter`), because nothing else checks what the endpoint claims.

## Common Mistakes

### CRITICAL: Trusting the search the browser sent

An endpoint that applies `search.filter` as given, or reads a tenant from `search.provider`, lets any user widen the filter or name another tenant. Authorize from the server session and add the tenant restriction on the server. Source: docs/security.md#use-the-engines-restricted-credentials.

### HIGH: A credential in the fingerprint

`fingerprint` is the string you pass, used as is in every query key, log line and devtools panel; nothing strips a token from it. Name the backend (`"catalogue-api"`), and put a version in it when the endpoint's answers change shape. Source: src/http.ts.

### HIGH: Dropping the signal

`fetch(url, { body })` without `signal` lets every superseded keystroke run to completion on the endpoint. The caller settles either way, so nothing looks wrong until the load shows up. Source: README.md#the-request.

### HIGH: Capturing the token when the Scout is built

`http({ request: () => fetch(url, { headers: { authorization: token } }) })` with a `token` captured at creation keeps sending the expired token after a refresh. Read it inside `request` from a getter or your auth client. Source: src/types/HttpRequest.ts.

### MEDIUM: Counting the total from the page

An endpoint answering `{ value: hits.length, accuracy: "exact" }` makes `page.next` end the list after one page. Answer the database's count with its real accuracy, or leave `total` out. Source: src/http.ts.

### MEDIUM: Expecting the adapter to retry

A search is sent once. Retries belong to TanStack Query (retry only `provider` errors) or to your client. Source: README.md#behavior.

## Completion

- `request` passes `signal`, reads credentials at call time, and throws on a non-OK status.
- `fingerprint` names the backend and holds no credential.
- The endpoint authorizes from its own session, allow-lists every field it receives, refuses what it cannot serve, and passes the conformance suite with `evaluates: true`.

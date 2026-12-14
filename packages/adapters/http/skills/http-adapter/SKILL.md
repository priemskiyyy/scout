---
name: http-adapter
description: "Use when a Scout index is served by your own backend endpoint
  with @priemskiyyy/scout-http: writing the request function with your own
  fetch or API client, passing the abort signal, reading a fresh auth token
  per request, validating an answer from a backend you do not control, typing
  request parameters as provider options, answering in Scout's wire format, or
  writing the endpoint so it trusts nothing the browser sends. Not for
  adapting a search engine SDK (write-adapter)."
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

## Rules

- Pass `signal` to your client, and read the credential inside `request` on every call (see Pass the signal and read credentials per request).
- Name the backend in `fingerprint`, and never put a credential in it (see Common Mistakes).
- Parse the answer inside `request` when the backend is not yours (see Validate an answer you do not vouch for).
- Type provider options only for request parameters you invented, never for credentials (see Type provider options for parameters you invented).
- Answer in the wire format with the total the database admits (see Answer in the wire format).
- Allow-list every field on the endpoint, and take the tenant from the server's session (see Write the endpoint as a trust boundary).

`http()` takes one `request` function and owns only the wire format. Your client keeps the address, authentication, headers, retries and status handling. The adapter adds no fetch, no retry, no queue and no cache, and `native` is the `request` you passed.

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

| What `request` does                      | What the caller gets                                     |
| ---------------------------------------- | -------------------------------------------------------- |
| Resolves with a `ScoutWireResponse`      | The result, with documents validated by the index schema |
| Resolves with `{ refusal: { message } }` | A `ScoutError` `unsupported-feature` with that message   |
| Throws or rejects                        | A `ScoutError` `provider`, with your error on `cause`    |
| Throws a `ScoutError`                    | That error, unchanged                                    |
| Is still running on abort or `dispose()` | `aborted` or `disposed`, at once                         |

`search` is the resolved portable request, and `JSON.stringify(search)` is its wire form. It holds these fields:

- `index` and `query`.
- `searchable` and `profile`.
- `sort`, as `{ name, by }` or `null`.
- `filter`, normalised, or `null`.
- `facets` and `highlights`.
- `page`.
- `provider`, the provider options.

## Core Patterns

### Pass the signal and read credentials per request

Use this when writing the `request` function for a backend behind your own authentication.

```ts
// src/requestCatalogue.ts
import type { HttpRequest, ScoutWireResponse } from "@priemskiyyy/scout-http";

export type AuthClient = { getAccessToken: () => Promise<string> };

export const createCatalogueRequest =
  (auth: AuthClient) =>
  async ({ search, signal }: HttpRequest) => {
    const response = await fetch("https://api.example.com/search", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${await auth.getAccessToken()}`,
      },
      body: JSON.stringify(search),
      signal,
    });

    if (!response.ok) {
      throw new Error(`The search endpoint answered ${response.status}.`);
    }

    const answer: ScoutWireResponse = await response.json();

    return answer;
  };
```

- `signal` aborts when TanStack Query supersedes a search or the `Scout` is disposed.
- Passed to `fetch`, it stops the request on the wire. Left out, the caller still settles at once, but the endpoint keeps working.
- Reading the token inside `request` means a refreshed token is used on the next search.
- The token is not part of any query key. When the user or tenant changes, build a new `Scout` and `QueryClient` instead (`@priemskiyyy/scout#scout-lifecycle`).

### Validate an answer you do not vouch for

Use this when the endpoint belongs to someone else, such as a partner's catalogue.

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

- The adapter reads the answer as typed, and checks nothing but documents.
- Extend the schema with the `total`, `facets` and `took` that backend sends.
- A body the schema rejects becomes a `provider` error, with the schema error on `cause`.

### Type provider options for parameters you invented

Use this when the endpoint takes a parameter of its own, such as a region.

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

    if (!response.ok) {
      throw new Error(`The search endpoint answered ${response.status}.`);
    }

    const answer: ScoutWireResponse = await response.json();

    return answer;
  },
});
```

- Without a type argument, the provider options type is `never`, so `.provider()` takes nothing.
- With one, `.provider({ region: "us" })` is typed, joins the query key, and arrives as `search.provider`.
- Provider options are request parameters, never credentials.

### Answer in the wire format

Use this when writing what the endpoint sends back.

```ts
import type { HighlightMarkers } from "@priemskiyyy/scout";
import {
  createHighlightMarkers,
  splitHighlight,
} from "@priemskiyyy/scout/adapter";
import type { ScoutWireResponse } from "@priemskiyyy/scout-http";
import type { Product } from "src/products";

type CatalogueRows = {
  rows: { product: Product; markedName: string; score: number }[];
  count: number;
};

export const answerSearch = async (
  queryCatalogue: (markers: HighlightMarkers) => Promise<CatalogueRows>,
) => {
  const markers = createHighlightMarkers();
  const { rows, count } = await queryCatalogue(markers);

  return {
    hits: rows.map(({ product, markedName, score }) => ({
      document: product,
      score,
      highlights: {
        name: [
          {
            path: ["name"],
            parts: splitHighlight(markedName, markers),
            truncated: false,
          },
        ],
      },
    })),
    total: { value: count, accuracy: "exact", scope: "matches" },
  } satisfies ScoutWireResponse;
};
```

The endpoint answers `{ hits, total?, facets?, took?, retrievable? }`, and only `hits` is required.

| Left out               | What the caller gets                        |
| ---------------------- | ------------------------------------------- |
| `total`                | `{ accuracy: "unknown", scope: "unknown" }` |
| A facet's `exhaustive` | `"unknown"`                                 |
| A hit's `highlights`   | No highlights                               |
| `took`                 | `null`                                      |

- Each hit is `{ document, highlights? }`. Anything else on it, such as a score, reaches `hit.native`.
- Facet values are sent as stored, and the core decodes them to the declared type.
- `retrievable` says how far paging reaches when the backend stops before its total.
- Highlights are Scout fragments, never markup. Build them on the server with `createHighlightMarkers` and `splitHighlight` from `@priemskiyyy/scout/adapter`.

### Write the endpoint as a trust boundary

Use this when writing the server handler that receives the browser's search.

```ts
// src/getRefusalMessage.ts
import type {
  AdapterSearchRequest,
  FilterExpression,
} from "@priemskiyyy/scout";

const searchableFields = ["name", "brand"];
const filterFields = ["brand", "price", "inStock"];
const facetFields = ["brand", "tags"];
const highlightFields = ["name"];
const sortFields = ["price"];
const maxPageSize = 50;

const getFilterFields = (filter: FilterExpression): string[] => {
  if (filter.type === "and" || filter.type === "or") {
    return filter.expressions.flatMap(getFilterFields);
  }

  if (filter.type === "not") {
    return getFilterFields(filter.expression);
  }

  return [filter.field];
};

export const getRefusalMessage = (search: AdapterSearchRequest) => {
  if (search.index !== "products") {
    return `This endpoint does not serve ${search.index}.`;
  }

  if (search.searchable.some((field) => !searchableFields.includes(field))) {
    return "This endpoint searches name and brand only.";
  }

  const filtered = search.filter === null ? [] : getFilterFields(search.filter);

  if (filtered.some((field) => !filterFields.includes(field))) {
    return "This endpoint filters by brand, price and stock only.";
  }

  if (search.facets.some((field) => !facetFields.includes(field))) {
    return "This endpoint counts brands and tags only.";
  }

  if (search.highlights.some((field) => !highlightFields.includes(field))) {
    return "This endpoint highlights names only.";
  }

  const sorted = search.sort === null ? [] : search.sort.by;

  if (sorted.some(({ field }) => !sortFields.includes(field))) {
    return "This endpoint sorts by price only.";
  }

  if (search.page.size > maxPageSize) {
    return `This endpoint answers at most ${maxPageSize} hits a page.`;
  }

  return null;
};
```

- The browser built `search`, so treat every field as untrusted, and check each against what the endpoint serves.
- Take the tenant and permissions from the server's own session, never from `search.provider` or the filter. Translate filter values into query parameters, never by string interpolation.
- Refuse what the endpoint cannot serve with `{ refusal: { message } }`, and report the total the database admits.
- Run `testSearchAdapter` from `@priemskiyyy/scout/testing` against a test instance with `evaluates: true` (see `@priemskiyyy/scout#write-adapter`), because nothing else checks what the endpoint claims.

## Common Mistakes

### CRITICAL: Trusting the search the browser sent

Wrong:

```ts
import type { AdapterSearchRequest } from "@priemskiyyy/scout";

type TenantSearch = AdapterSearchRequest<{ tenantId: string }>;

export const handleSearch = (
  search: TenantSearch,
  queryCatalogue: (tenantId: string, search: TenantSearch) => Promise<unknown>,
) => queryCatalogue(search.provider?.tenantId ?? "", search);
```

Correct:

```ts
import type { AdapterSearchRequest } from "@priemskiyyy/scout";
import { getRefusalMessage } from "src/getRefusalMessage";

type Session = { tenantId: string };

export const handleSearch = async (
  session: Session,
  search: AdapterSearchRequest,
  queryCatalogue: (
    tenantId: string,
    search: AdapterSearchRequest,
  ) => Promise<unknown>,
) => {
  const message = getRefusalMessage(search);

  if (message !== null) {
    return { refusal: { message } };
  }

  return queryCatalogue(session.tenantId, search);
};
```

An endpoint that applies `search.filter` as given, or reads a tenant from `search.provider`, lets any user widen the filter or name another tenant. Authorize from the server session, allow-list every field, and add the tenant restriction on the server. Source: docs/security.md#use-the-engines-restricted-credentials.

### HIGH: A credential in the fingerprint

Wrong:

```ts
import { http } from "@priemskiyyy/scout-http";
import { createCatalogueRequest } from "src/requestCatalogue";
import type { AuthClient } from "src/requestCatalogue";

export const createCatalogueAdapter = (auth: AuthClient, apiKey: string) =>
  http({
    fingerprint: `catalogue-api:${apiKey}`,
    request: createCatalogueRequest(auth),
  });
```

Correct:

```ts
import { http } from "@priemskiyyy/scout-http";
import { createCatalogueRequest } from "src/requestCatalogue";
import type { AuthClient } from "src/requestCatalogue";

export const createCatalogueAdapter = (auth: AuthClient) =>
  http({
    fingerprint: "catalogue-api:v2",
    request: createCatalogueRequest(auth),
  });
```

`fingerprint` is used as is in every query key, log line and devtools panel, and nothing strips a token from it. Name the backend, and put a version in it when the endpoint's answers change shape. Source: src/http.ts.

### HIGH: Dropping the signal

Wrong:

```ts
import type { HttpRequest } from "@priemskiyyy/scout-http";

export const sendSearch = ({ search }: HttpRequest) =>
  fetch("https://api.example.com/search", {
    method: "POST",
    body: JSON.stringify(search),
  });
```

Correct:

```ts
import type { HttpRequest } from "@priemskiyyy/scout-http";

export const sendSearch = ({ search, signal }: HttpRequest) =>
  fetch("https://api.example.com/search", {
    method: "POST",
    body: JSON.stringify(search),
    signal,
  });
```

Without `signal`, every superseded keystroke runs to completion on the endpoint. The caller settles either way, so nothing looks wrong until the load shows up. Source: README.md#the-request.

### HIGH: Capturing the token when the Scout is built

Wrong:

```ts
import type { HttpRequest } from "@priemskiyyy/scout-http";

export const createSendSearch =
  (token: string) =>
  ({ search, signal }: HttpRequest) =>
    fetch("https://api.example.com/search", {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify(search),
      signal,
    });
```

Correct:

```ts
import type { HttpRequest } from "@priemskiyyy/scout-http";

export const createSendSearch =
  (getToken: () => string) =>
  ({ search, signal }: HttpRequest) =>
    fetch("https://api.example.com/search", {
      method: "POST",
      headers: { authorization: `Bearer ${getToken()}` },
      body: JSON.stringify(search),
      signal,
    });
```

A token captured when the `Scout` is built keeps being sent after a refresh, long after it expired. Read it inside `request` from a getter or your auth client. Source: src/types/HttpRequest.ts.

### MEDIUM: Counting the total from the page

An endpoint answering `{ value: hits.length, accuracy: "exact" }` makes `page.next` end the list after one page. Answer the database's count with its real accuracy, or leave `total` out. Source: src/http.ts.

### MEDIUM: Expecting the adapter to retry

A search is sent once. Retries belong to TanStack Query, which should retry only `provider` errors, or to your client. Source: README.md#behavior.

## Completion

- Typing quickly in the search box shows superseded requests as cancelled in the browser's network panel. If they complete instead, pass `signal` to your client.
- After a token refresh, the next search sends the new token. If it sends the old one, read the token inside `request` from a getter or your auth client.
- `request` throws on a non-OK status, so an endpoint failure reaches the screen as a `provider` error. If an error body is read as an answer instead, check `response.ok` before parsing.
- `search.key()` shows the fingerprint as a backend name with no credential in it. If a token or key appears, replace the fingerprint with the backend's name.
- `testSearchAdapter` with `evaluates: true` passes against a test instance of the endpoint, and a search for an unserved field gets a refusal. If either fails, allow-list the field on the endpoint, refuse the rest, and take the tenant from the session.

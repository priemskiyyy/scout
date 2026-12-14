---
name: scout-lifecycle
description: "Use when deciding where a Scout instance lives and when it ends
  with @priemskiyyy/scout: one instance for the app, per signed-in session or
  per server request, replacing it on sign-out or an account, tenant or
  permission change, letting components read the current instance, aborting
  searches, keeping credentials out of query keys, restricting results with
  engine keys instead of filters, or calling the engine client directly. Not
  for declaring indexes (declare-indexes) or caching searches
  (@priemskiyyy/scout-tanstack-query#query-searches)."
metadata:
  purpose: "Teach who creates, owns and disposes a Scout, so results computed under one account, tenant or request can never reach another, and so code observes the current instance instead of a copied, disposed one."
  type: core
  library: "@priemskiyyy/scout"
  library_version: "0.1.1"
sources:
  - src/utils/Scout.ts
  - src/utils/internal/executeSearch.ts
  - src/types/SearchAdapter.ts
  - priemskiyyy/scout:docs/security.md
  - priemskiyyy/scout:docs/native-access.md
  - priemskiyyy/scout:docs/internals/query-identity.md
  - priemskiyyy/scout:docs/adapters.md
requires:
  - declare-indexes
---

# Owning a Scout

Read declare-indexes first: this skill decides where the `new Scout(...)` it describes lives.

A `Scout` holds no results and no cache. Its only state is whether it has been disposed, and it borrows the engine client rather than owning it. So a security context change is never a cache flush: it is a new instance, built with the new context's credentials, next to a fresh query cache.

## Rules

- Create one `Scout` per security context: one for a public catalogue, one per signed-in session, one per server request (see Setup).
- Start and end a session, `Scout` and `QueryClient` together, in the handlers that change the credential, never in render code or an effect (see Let components read the current instance).
- Read the instance at render time through context, never from a module constant or an old closure (see Let components read the current instance).
- Restrict what a user may see with a key minted on your server, never with a filter (see Common Mistakes).
- Keep every credential out of fingerprints, provider options and query keys (see Keep credentials out of identity).

## Setup

```ts
// src/createScout.ts
import { Scout } from "@priemskiyyy/scout";
import { typesense } from "@priemskiyyy/scout-typesense";
import { SearchClient } from "typesense";
import { products } from "src/products";

export const createScout = (searchKey: string) => {
  const client = new SearchClient({
    nodes: [{ host: "search.example.com", port: 443, protocol: "https" }],
    apiKey: searchKey,
  });

  return new Scout({
    indexes: { products },
    adapters: { products: typesense({ client, collection: "products" }) },
  });
};
```

| Situation                                                      | Owner                                                        |
| -------------------------------------------------------------- | ------------------------------------------------------------ |
| A public catalogue, with one search-only key for every visitor | One module-level `Scout`, never disposed                     |
| Per-user or per-tenant results, from a scoped key or a token   | One `Scout` per session, disposed when the session ends      |
| Server rendering                                               | One `Scout` per request, beside that request's `QueryClient` |
| Tests and hot module replacement                               | The test or module that created it disposes it               |

The index declaration is frozen and holds no credential, so every instance shares it.

## Core Patterns

### Replace the instance when the security context changes

Use this when results depend on who is signed in, which tenant is active or which permissions apply.

```ts
// src/searchSession.ts
import { QueryClient } from "@tanstack/react-query";
import { createScout } from "src/createScout";

export type SearchSession = {
  scout: ReturnType<typeof createScout>;
  queryClient: QueryClient;
};

export const startSearchSession = (searchKey: string): SearchSession => ({
  scout: createScout(searchKey),
  queryClient: new QueryClient(),
});

export const endSearchSession = (session: SearchSession) => {
  session.scout.dispose();
  session.queryClient.clear();
};
```

- Mint the restricted key on your server and build the session from it: a Typesense scoped key, an Algolia secured key or a Meilisearch tenant token.
- On sign-out, an account switch, a tenant switch or a permission change, end the old session and start a new one.
- `dispose()` is synchronous and idempotent. Every search still in flight rejects at once with `disposed`, and a late answer is refused.
- Each adapter's `dispose` runs once even when another throws: one failure is rethrown, and several arrive as an `AggregateError`. Injected clients stay open, so close them yourself after `dispose()` if you own them.

### Let components read the current instance

Use this in a React app whose search session changes while the app runs.

```tsx
// src/SearchSessionProvider.tsx
import { QueryClientProvider } from "@tanstack/react-query";
import { createContext, useContext } from "react";
import type { ReactNode } from "react";
import type { SearchSession } from "src/searchSession";

const ScoutContext = createContext<SearchSession["scout"] | null>(null);

export const useScout = () => {
  const scout = useContext(ScoutContext);

  if (scout === null) {
    throw new Error("useScout must be called inside SearchSessionProvider.");
  }

  return scout;
};

type SearchSessionProviderProps = {
  session: SearchSession;
  children: ReactNode;
};

export const SearchSessionProvider = ({
  session,
  children,
}: SearchSessionProviderProps) => (
  <QueryClientProvider client={session.queryClient}>
    <ScoutContext.Provider value={session.scout}>
      {children}
    </ScoutContext.Provider>
  </QueryClientProvider>
);
```

```tsx
// src/App.tsx
import { useState } from "react";
import { ProductSearch } from "src/ProductSearch";
import { SearchSessionProvider } from "src/SearchSessionProvider";
import { endSearchSession, startSearchSession } from "src/searchSession";
import type { SearchSession } from "src/searchSession";
import { SignInForm } from "src/SignInForm";

export const App = () => {
  const [session, setSession] = useState<SearchSession | null>(null);

  const handleSignedIn = (searchKey: string) => {
    setSession(startSearchSession(searchKey));
  };

  if (session === null) {
    return <SignInForm onSignedIn={handleSignedIn} />;
  }

  const handleSignOut = () => {
    endSearchSession(session);
    setSession(null);
  };

  return (
    <SearchSessionProvider session={session}>
      <button type="button" onClick={handleSignOut}>
        Sign out
      </button>
      <ProductSearch />
    </SearchSessionProvider>
  );
};
```

- Components call `useScout().index("products")` at render time.
- The handlers that change the credential start and end the session, so the old one ends in the event that changes the security context, once, not a render later.
- Sign-out unmounts every component that searched, which matters because a mounted `useQuery` keeps the `QueryClient` it started with. An account or tenant switch that skips sign-out remounts the provider with a `key` instead.
- In Vue or Solid, hold the instance in a `shallowRef` or a signal and build searches from it inside `computed` or `createMemo`.

### Scope a Scout to one server request

Use this in server rendering, a route loader or an API handler.

```ts
import { createScout } from "src/createScout";

export const loadSearchPage = async (searchKey: string, text: string) => {
  const scout = createScout(searchKey);

  try {
    return await scout.index("products").search(text).execute();
  } finally {
    scout.dispose();
  }
};
```

- Scout keeps no module-level state and reads no `process.env`, so a request-scoped instance is safe by construction.
- Build it with the requesting user's credential, next to the per-request `QueryClient`, and dehydrate only what that user may see.
- A server instance holding an admin or write key must never render results the client then refetches with its own key: the first render would show more than the second.

### Abort what nobody waits for

Use this outside TanStack Query, when a search's answer is no longer needed.

```ts
import { ScoutError } from "@priemskiyyy/scout";
import { scout } from "src/search";

const controller = new AbortController();

const boots = scout.index("products").search("boots");
const pending = boots.execute({ signal: controller.signal });

controller.abort();

const result = await pending.catch((error) => {
  if (error instanceof ScoutError && error.code === "aborted") {
    return null;
  }
  throw error;
});
```

- An aborted search always settles at once with `aborted`, so the abort is the one rejection to expect here; anything else still throws.
- TanStack Query passes its own signal for you (`@priemskiyyy/scout-tanstack-query#query-searches`).
- Whether the request also stops on the wire is the adapter's, as the table below shows. Debounce typing on an engine that bills per query.

| Engine                                                     | What an abort does on the wire                                        |
| ---------------------------------------------------------- | --------------------------------------------------------------------- |
| Typesense, Meilisearch, MongoDB, Elasticsearch, OpenSearch | Cancels the request                                                   |
| HTTP                                                       | Cancels it when your `request` passes the signal on                   |
| Algolia                                                    | Nothing: the client takes no signal, so it still runs and still bills |
| Orama, MiniSearch, Fuse.js                                 | Nothing: they run in process and take no signal                       |

### Keep credentials out of identity

Use this when adding provider options, writing an adapter's fingerprint, or checking what a query key reveals.

```ts
import { scout } from "src/search";

const boots = scout.index("products").search("boots");

console.log(JSON.stringify(boots.provider({ num_typos: 1 }).key()));
```

- `search.key()` holds the adapter's `fingerprint()` and every provider option, and it reaches cache keys, logs and devtools.
- A fingerprint names the collection or the corpus revision, never a key, a tenant token or a session id. A token passed through `.provider()` is a token in every query key.
- When a credential decides the answer, change the instance and its `QueryClient`, never the key.
- Separate per-user caches with a `QueryClient` per security context, not with a user id appended to a key.

### Use `index.native` only for calls Scout cannot model

Use this for a call or result shape Scout does not map, such as a grouped, vector or multi-search.

```ts
import { scout } from "src/search";

const products = scout.index("products");

const grouped = await products.native
  .collections("products")
  .documents()
  .search({ q: "boots", query_by: "name", group_by: "brand" }, {});
```

- `native` is the client the application injected, not a wrapper.
- A call through it skips everything Scout adds: no refusal, escaping or validation, no total accuracy or highlight parts, and no query identity, so TanStack Query invalidation never refetches it.
- For a parameter on a normal search, use `.provider()` instead.
- `hit.native` and `result.native` cost nothing: they keep the engine's raw hit and response, scores included, on a validated result.

## Common Mistakes

### CRITICAL: One instance and one cache across accounts

Wrong:

```ts
import type { QueryClient } from "@tanstack/react-query";
import { createScout } from "src/createScout";

export const switchTenant = (queryClient: QueryClient, searchKey: string) => ({
  scout: createScout(searchKey),
  queryClient,
});
```

Correct:

```ts
import { endSearchSession, startSearchSession } from "src/searchSession";
import type { SearchSession } from "src/searchSession";

export const switchTenant = (current: SearchSession, searchKey: string) => {
  endSearchSession(current);

  return startSearchSession(searchKey);
};
```

Keeping the same `Scout` and `QueryClient` after sign-out, or after switching tenant, serves results fetched under the previous credentials from the cache, and a search in flight can land in the new session. Dispose the instance, clear or replace the `QueryClient`, and build a new `Scout` from the new credential. Source: docs/security.md#one-scout-per-security-context.

### CRITICAL: A module singleton on the server

Wrong:

```ts
import { scout } from "src/search";

export const loadSearchPage = (text: string) =>
  scout.index("products").search(text).page({ size: 20 }).execute();
```

Correct:

```ts
import { createScout } from "src/createScout";

export const loadSearchPage = async (searchKey: string, text: string) => {
  const scout = createScout(searchKey);

  try {
    return await scout.index("products").search(text).execute();
  } finally {
    scout.dispose();
  }
};
```

A module-level `Scout` on a server is shared by every request. Built with one user's scoped key it answers for everyone, and built with an admin key it renders more than the client is allowed to refetch. Source: docs/security.md#server-rendering.

### HIGH: Treating filters as authorization

Wrong:

```ts
import { scout } from "src/search";

export const searchTenantProducts = (tenantId: string, text: string) =>
  scout
    .index("products")
    .search(text)
    .where((product) => product.tenantId.eq(tenantId));
```

Correct:

```ts
import type { Client } from "typesense";

export const createTenantSearchKey = (
  adminClient: Client,
  searchKey: string,
  tenantId: string,
) =>
  adminClient.keys().generateScopedSearchKey(searchKey, {
    filter_by: `tenantId:=${tenantId}`,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
  });
```

A `.where()` in a browser is a request parameter the user can change. Per-tenant rules belong in a restricted credential minted by the engine on your server, as above, or in a filter your server adds behind your own endpoint. Source: docs/security.md#use-the-engines-restricted-credentials.

### HIGH: Creating or disposing a Scout in render code

Wrong:

```tsx
import { useQuery } from "@tanstack/react-query";
import { queryOptions } from "@priemskiyyy/scout-tanstack-query";
import { createScout } from "src/createScout";
import { ProductHits } from "src/ProductHits";

type ProductSearchProps = { searchKey: string; text: string };

export const ProductSearch = ({ searchKey, text }: ProductSearchProps) => {
  const products = createScout(searchKey).index("products");
  const { data } = useQuery(queryOptions(products.search(text)));

  return <ProductHits result={data} />;
};
```

Correct:

```tsx
import { useQuery } from "@tanstack/react-query";
import { queryOptions } from "@priemskiyyy/scout-tanstack-query";
import { ProductHits } from "src/ProductHits";
import { useScout } from "src/SearchSessionProvider";

type ProductSearchProps = { text: string };

export const ProductSearch = ({ text }: ProductSearchProps) => {
  const products = useScout().index("products");
  const { data } = useQuery(queryOptions(products.search(text)));

  return <ProductHits result={data} />;
};
```

`new Scout(...)` in a component body creates an instance per render, and a cleanup that disposes on every render rejects in-flight searches with `disposed`. Pairing `useMemo` creation with effect-cleanup disposal leaves a disposed instance after a StrictMode double run, so create and dispose in the handlers that change the credential. Source: docs/troubleshooting.md#disposed.

### HIGH: Swapping the session from an effect keyed on the credential

Wrong:

```tsx
import { useEffect } from "react";
import { endSearchSession, startSearchSession } from "src/searchSession";

type SearchSessionOwnerProps = { searchKey: string };

export const SearchSessionOwner = ({ searchKey }: SearchSessionOwnerProps) => {
  useEffect(() => {
    const session = startSearchSession(searchKey);
    return () => endSearchSession(session);
  }, [searchKey]);

  return null;
};
```

Correct:

```tsx
import { useState } from "react";
import { endSearchSession, startSearchSession } from "src/searchSession";
import type { SearchSession } from "src/searchSession";
import { SignInForm } from "src/SignInForm";

export const App = () => {
  const [session, setSession] = useState<SearchSession | null>(null);

  const handleSignedIn = (searchKey: string) => {
    setSession(startSearchSession(searchKey));
  };

  if (session === null) {
    return <SignInForm onSignedIn={handleSignedIn} />;
  }

  const handleSignOut = () => {
    endSearchSession(session);
    setSession(null);
  };

  return (
    <button type="button" onClick={handleSignOut}>
      Sign out
    </button>
  );
};
```

The effect reacts a render late: the first render after a switch still searches the old instance, its cleanup then rejects those searches with `disposed`, and mounted queries keep the old `QueryClient`, because a `useQuery` never changes client. Start and end the session in the sign-in and sign-out handlers, and let the provider only provide it. Source: docs/security.md#one-scout-per-security-context.

### HIGH: Capturing an instance that a session swap disposes

Wrong:

```ts
import { startSearchSession } from "src/searchSession";

const session = startSearchSession(sessionStorage.getItem("searchKey") ?? "");

export const products = session.scout.index("products");
```

Correct:

```ts
import type { SearchSession } from "src/searchSession";

export const searchProducts = (session: SearchSession, text: string) =>
  session.scout.index("products").search(text);
```

A module-level index handle, or a closure that captured the old `scout`, keeps searching the disposed instance after a swap, and every search rejects with `disposed`. Read the instance from the current session at the time of the search, as `useScout()` does in a component. Source: src/utils/internal/executeSearch.ts.

### MEDIUM: Expecting `dispose()` to close the client

Scout borrowed the client, so `dispose()` leaves it open, and the bundled adapters own nothing to release. Close a client you own after disposing. Source: src/utils/Scout.ts.

## Completion

- Search the code for `new Scout(` and `createScout(`: exactly one place creates each instance, and the same owner disposes it when its security context or request ends. If a component body or an effect creates or disposes one, move that into the sign-in and sign-out handlers.
- Sign out and sign in as another user: no result from the first session renders, and no search rejects with `disposed` in normal use. If old results render, the `QueryClient` survived the swap, so end the session with both `dispose()` and a cleared or new client. If `disposed` appears, something captured the old instance, so read it with `useScout()` at render time.
- Log `JSON.stringify(search.key())` for a search on each index: it shows only index names, fields, values and corpus revisions. If a key, a token or a session id appears, remove it from the fingerprint or the provider options.
- Server code builds a `Scout` per request with that request's credential. If a server module imports a module-level `scout`, replace it with `createScout(searchKey)` per request.

---
name: scout-lifecycle
description: "Use when deciding where a Scout instance lives and when it ends
  (@priemskiyyy/scout): one Scout per application or per security context,
  scout.dispose() on sign-out or an account, tenant or permission change, one
  Scout per request in server rendering, holding the current instance so
  components never search a disposed one, aborting searches and which engines
  cancel on the wire, keeping credentials out of fingerprints, provider
  options and query keys, filters versus restricted keys, and what the
  index.native client escape hatch costs."
metadata:
  purpose: "Teach who creates, owns and disposes a Scout, so results computed under one account, tenant or request can never reach another, and so code observes the current instance instead of a copied, disposed one."
  type: core
  library: "@priemskiyyy/scout"
  library_version: "0.1.0"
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

| Situation                                                 | Owner                                                        |
| --------------------------------------------------------- | ------------------------------------------------------------ |
| Public catalogue, one search-only key for every visitor   | one module-level `Scout`, never disposed                     |
| Per-user or per-tenant results (scoped key, tenant token) | one `Scout` per session, disposed when the session ends      |
| Server rendering                                          | one `Scout` per request, beside that request's `QueryClient` |
| Tests and hot module replacement                          | the test or module that created it disposes it               |

The index declaration is frozen and holds no credential, so every instance shares it.

## Core Patterns

### Replace the instance when the security context changes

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

Mint the restricted key (Typesense scoped key, Algolia secured key, Meilisearch tenant token) on your server and build the session from it. On sign-out, an account switch, a tenant switch or a permission change, end the old session and start a new one. `dispose()` is synchronous and idempotent: every search still in flight rejects at once with `disposed`, a late answer is refused, and each adapter's `dispose` runs once even when another throws (one failure is rethrown, several arrive as an `AggregateError`). Injected clients stay open; close them yourself after `dispose()` if you own them.

### Let components read the current instance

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

Components call `useScout().index("products")` at render time. The handlers that change the credential start and end the session, so the old one ends in the event that changes the security context, once, not a render later. Sign-out unmounts every component that searched, which matters because a mounted `useQuery` keeps the `QueryClient` it started with; an account or tenant switch that skips sign-out remounts the provider with a `key` instead. In Vue or Solid, hold the instance in a `shallowRef` or a signal and build searches from it inside `computed` or `createMemo`.

### Scope a Scout to one server request

```ts
import { createScout } from "src/createScout";

export const loadSearchPage = async (searchKey: string, text: string) => {
  const scout = createScout(searchKey);

  try {
    return await scout
      .index("products")
      .search(text)
      .page({ size: 20 })
      .execute();
  } finally {
    scout.dispose();
  }
};
```

Scout keeps no module-level state and reads no `process.env`, so a request-scoped instance is safe by construction. Build it with the requesting user's credential, next to the per-request `QueryClient`, and dehydrate only what that user may see. A server instance holding an admin or write key must never render results the client then refetches with its own key: the first render would show more than the second.

### Abort what nobody waits for

```ts
import { ScoutError } from "@priemskiyyy/scout";
import { scout } from "src/search";

const controller = new AbortController();

const pending = scout
  .index("products")
  .search("boots")
  .execute({ signal: controller.signal });

controller.abort();

const result = await pending.catch((error) => {
  if (error instanceof ScoutError && error.code === "aborted") {
    return null;
  }

  throw error;
});
```

An aborted search always settles at once with `aborted`, so the abort is the one rejection to expect here; anything else still throws. Whether the request also stops on the wire is the adapter's: Typesense, Meilisearch, MongoDB, Elasticsearch and OpenSearch cancel it, HTTP cancels when your `request` passes the signal on, Algolia's client takes no signal, so an aborted Algolia search still runs and still bills. Orama, MiniSearch and Fuse.js run in process and take no signal. TanStack Query passes its own signal for you (`@priemskiyyy/scout-tanstack-query#query-searches`); debounce typing on a per-query billed engine.

### Keep credentials out of identity

`search.key()` holds the adapter's `fingerprint()` and every provider option, and it reaches cache keys, logs and devtools. A fingerprint names the collection or corpus revision and never a key, tenant token or session id; a token passed through `.provider()` is a token in every query key. When a credential decides the answer, change the instance and its `QueryClient`, never the key. Separate per-user caches with a `QueryClient` per security context, not with a user id appended to a key.

### Use `index.native` only for calls Scout cannot model

```ts
import { scout } from "src/search";

const products = scout.index("products");

const grouped = await products.native
  .collections("products")
  .documents()
  .search({ q: "boots", query_by: "name", group_by: "brand" }, {});
```

`native` is the client the application injected, not a wrapper. A call through it gets no refusal, no escaping, no validation, no total accuracy, no highlight parts and no query identity, so TanStack Query invalidation never refetches it. Use it for a different call or result shape (a grouped, vector or multi-search), and `.provider()` for a parameter on a normal search. `hit.native` and `result.native` cost nothing: they keep the engine's raw hit and response, scores included, on a validated result.

## Common Mistakes

### CRITICAL: One instance and one cache across accounts

Keeping the same `Scout` and `QueryClient` after sign-out, or after switching tenant, serves results fetched under the previous credentials from the cache, and a search in flight can land in the new session. Dispose the instance, clear or replace the `QueryClient`, and build a new `Scout` from the new credential. Source: docs/security.md#one-scout-per-security-context.

### CRITICAL: A module singleton on the server

A module-level `Scout` on a server is shared by every request. Built with one user's scoped key it answers for everyone; built with an admin key it renders more than the client is allowed to refetch. Create one per request. Source: docs/security.md#server-rendering.

### HIGH: Treating filters as authorization

`.where((product) => product.tenantId.eq(tenant))` in a browser is a request parameter the user can change. Per-tenant rules belong in a restricted credential minted by the engine, or in a filter your server adds behind your own endpoint. Source: docs/security.md#use-the-engines-restricted-credentials.

### HIGH: Creating or disposing a Scout in render code

`new Scout(...)` in a component body creates an instance per render, and a cleanup that disposes on every render rejects in-flight searches with `disposed`. Pairing `useMemo` creation with effect-cleanup disposal leaves a disposed instance after a StrictMode double run. Create and dispose in the handlers that change the credential. Source: docs/troubleshooting.md#disposed.

### HIGH: Swapping the session from an effect keyed on the credential

An effect that starts the session from a `searchKey` prop and ends it in its cleanup reacts a render late: the first render after a switch still searches the old instance, its cleanup then rejects those searches with `disposed`, and mounted queries keep the old `QueryClient`, because a `useQuery` never changes client. Start and end the session in the sign-in and sign-out handlers, and let the provider only provide it. Source: docs/security.md#one-scout-per-security-context.

### HIGH: Capturing an instance that a session swap disposes

A module-level `const products = createScout(key).index("products")`, or a closure that captured the old `scout`, keeps searching the disposed instance after a swap, and every search rejects with `disposed`. Read the instance from the session at the time of the search. Source: src/utils/internal/executeSearch.ts.

### MEDIUM: Expecting `dispose()` to close the client

Scout borrowed the client, so `dispose()` leaves it open, and the bundled adapters own nothing to release. Close a client you own after disposing. Source: src/utils/Scout.ts.

## Completion

- Exactly one place creates each `Scout`, and the same place disposes it when its security context or request ends.
- After a simulated sign-out and sign-in, no result from the first session renders, and no search rejects with `disposed` in normal use.
- No fingerprint, provider option or query key contains a credential; `JSON.stringify(search.key())` shows only index names, fields, values and corpus revisions.
- Server code builds a `Scout` per request with that request's credential.

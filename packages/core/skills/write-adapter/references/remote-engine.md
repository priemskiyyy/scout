# A remote engine adapter

The full sketch behind write-adapter's minimal remote adapter: highlights through per-search markers, provider options with reserved keys, and the filter tree an engine with its own filter language receives.

## The adapter

```ts
import { ScoutError } from "@priemskiyyy/scout";
import type {
  AdapterSearchRequest,
  HighlightFragment,
  SearchAdapter,
  SearchTotal,
} from "@priemskiyyy/scout";
import {
  createHighlightMarkers,
  splitHighlight,
} from "@priemskiyyy/scout/adapter";

type EngineParameters = {
  q: string;
  fields: string[];
  offset: number;
  limit: number;
  preTag: string;
  postTag: string;
  highlight: string[];
  typoTolerance?: number;
};

type EngineResponse = {
  hits: { source: unknown; snippets: Record<string, string> }[];
  count: number;
  countIsEstimate: boolean;
  tookMs?: number;
};

export type EngineClient = {
  search: (
    collection: string,
    parameters: EngineParameters,
    options: { signal: AbortSignal },
  ) => Promise<EngineResponse>;
};

export type EngineSearchOptions = Pick<EngineParameters, "typoTolerance">;

const MAX_PAGE_SIZE = 100;

const RESERVED_OPTIONS = [
  "q",
  "fields",
  "offset",
  "limit",
  "preTag",
  "postTag",
  "highlight",
];

const getTotal = (response: EngineResponse): SearchTotal => ({
  value: response.count,
  accuracy: response.countIsEstimate ? "estimated" : "exact",
  scope: "matches",
});

const getParameters = (
  request: AdapterSearchRequest<EngineSearchOptions>,
  preTag: string,
  postTag: string,
): EngineParameters => ({
  ...request.provider,
  q: request.query,
  fields: [...request.searchable],
  offset: (request.page.current - 1) * request.page.size,
  limit: request.page.size,
  preTag,
  postTag,
  highlight: [...request.highlights],
});

export const engine = ({
  client,
  collection,
}: {
  client: EngineClient;
  collection: string;
}): SearchAdapter<
  EngineClient,
  EngineSearchOptions,
  EngineResponse["hits"][number],
  EngineResponse
> => ({
  name: "engine",
  native: client,
  fingerprint: () => collection,
  reservedOptions: RESERVED_OPTIONS,
  search: async (request, { signal }) => {
    if (request.page.size > MAX_PAGE_SIZE) {
      throw new ScoutError({
        code: "unsupported-feature",
        message: `Engine returns at most ${MAX_PAGE_SIZE} hits a page.`,
      });
    }

    if (request.filter !== null || request.sort !== null) {
      throw new ScoutError({
        code: "unsupported-feature",
        message: "This sketch translates no filters or sorts.",
      });
    }

    if (request.facets.length > 0) {
      throw new ScoutError({
        code: "unsupported-feature",
        message: "This sketch requests no facets.",
      });
    }

    const markers = createHighlightMarkers();

    const response = await client.search(
      collection,
      getParameters(request, markers.open, markers.close),
      { signal },
    );

    return {
      hits: response.hits.map((hit) => ({
        document: hit.source,
        highlights: Object.fromEntries(
          request.highlights.map((field): [string, HighlightFragment[]] => {
            const snippet = hit.snippets[field];

            if (snippet === undefined) {
              return [field, []];
            }

            return [
              field,
              [
                {
                  path: [field],
                  parts: splitHighlight(snippet, markers),
                  truncated: "unknown",
                },
              ],
            ];
          }),
        ),
        native: hit,
      })),
      total: getTotal(response),
      facets: {},
      took: response.tookMs ?? null,
      native: response,
    };
  },
});
```

- Highlights are requested with markers minted per search by `createHighlightMarkers()`, and each snippet is split back into parts with `splitHighlight()`. A field the engine returned no snippet for maps to `[]`.
- Provider options are typed as the engine's parameters minus what the adapter writes, here `typoTolerance` only. The keys the adapter writes are listed in `reservedOptions`, so the core refuses a JavaScript caller that sets one.
- The raw hit and response go back as `native`, so the application can read the engine's own fields.

## Translating the filter tree

```ts
import type {
  FilterExpression,
  FilterOperator,
  FilterValue,
} from "@priemskiyyy/scout";

type Operand = FilterValue | readonly FilterValue[];

const OPERATORS = {
  eq: "=",
  neq: "!=",
  gt: ">",
  gte: ">=",
  lt: "<",
  lte: "<=",
  in: "IN",
  "not-in": "NOT IN",
} satisfies Record<Exclude<FilterOperator, "between">, string>;

const encode = (value: Operand): string => {
  if (typeof value === "string") {
    return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return `${value}`;
  }

  return `[${value.map(encode).join(", ")}]`;
};

export const translateFilter = (expression: FilterExpression): string => {
  if (expression.type === "and" || expression.type === "or") {
    const joiner = expression.type === "and" ? " AND " : " OR ";

    return `(${expression.expressions.map(translateFilter).join(joiner)})`;
  }

  if (expression.type === "not") {
    return `NOT ${translateFilter(expression.expression)}`;
  }

  if (expression.operator === "between") {
    const [min, max] = expression.value;

    return `${expression.field} BETWEEN ${min} AND ${max}`;
  }

  const operator = OPERATORS[expression.operator];

  return `${expression.field} ${operator} ${encode(expression.value)}`;
};
```

This grammar is made up: map each node onto the engine's own syntax and escaping rules.

- The filter is `null` when nothing is filtered out, and never reaches the adapter when it can match nothing.
- Every group has at least two members and none of its own kind. Set operands are sorted and de-duplicated, and each comparison carries its operator's value type, so a translator reads operands and never checks them. The AST spells the set negation `"not-in"`.
- `OPERATORS` satisfies a record over every operator but `between`, so an operator Scout adds later fails the build until the translator maps it.
- Escape every string value, because the conformance suite sends `a"b\c:d`. Map `eq` to the engine's exact equality, never a token match, and push a negation down where the engine cannot negate a group. The opposite range is not a negation: lists and missing fields fall on both sides or on neither. Send a value that ends in a backslash to the real engine, right before another value.
- Refuse a tree or a field the engine cannot express with `unsupported-feature`, and a value it cannot encode with `configuration`.

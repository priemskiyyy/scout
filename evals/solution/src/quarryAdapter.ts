import { ScoutError } from "@priemskiyyy/scout";
import type {
  FilterComparison,
  FilterExpression,
  FilterValue,
  SearchAdapter,
} from "@priemskiyyy/scout";
import {
  createHighlightMarkers,
  splitHighlight,
} from "@priemskiyyy/scout/adapter";
import type { QuarryAnswer, QuarryClient, QuarryQuery } from "src/quarry";

const MAX_PAGE_SIZE = 50;

const RESERVED_OPTIONS = [
  "shelf",
  "text",
  "fields",
  "filter",
  "orderBy",
  "page",
  "pageSize",
  "facets",
  "mark",
];

const getValue = (value: FilterValue) =>
  typeof value === "string"
    ? `"${value.replaceAll('"', '""')}"`
    : String(value);

// The comparisons that find what a filter finds when one of them does.
const getTerms = (comparison: FilterComparison) => {
  const { field } = comparison;

  if (comparison.operator === "eq" || comparison.operator === "neq") {
    return [`${field} = ${getValue(comparison.value)}`];
  }

  if (comparison.operator === "in" || comparison.operator === "not-in") {
    return comparison.value.map((member) => `${field} = ${getValue(member)}`);
  }

  if (comparison.operator === "gt") {
    return [`${field} > ${comparison.value}`];
  }

  if (comparison.operator === "gte") {
    return [`${field} >= ${comparison.value}`];
  }

  if (comparison.operator === "lt") {
    return [`${field} < ${comparison.value}`];
  }

  if (comparison.operator === "lte") {
    return [`${field} <= ${comparison.value}`];
  }

  if (comparison.operator === "between") {
    const [min, max] = comparison.value;

    return [`${field} ${min} TO ${max}`];
  }

  return [];
};

const getFilter = (
  expression: FilterExpression,
  isNegated: boolean,
): string => {
  if (expression.type === "not") {
    return getFilter(expression.expression, !isNegated);
  }

  if (expression.type === "comparison") {
    const { operator } = expression;
    const isNot = (operator === "neq" || operator === "not-in") !== isNegated;
    const terms = getTerms(expression);

    return isNot
      ? `(${terms.map((term) => `NOT ${term}`).join(" AND ")})`
      : `(${terms.join(" OR ")})`;
  }

  const joiner = (expression.type === "and") === isNegated ? " OR " : " AND ";

  return `(${expression.expressions
    .map((member) => getFilter(member, isNegated))
    .join(joiner)})`;
};

export const quarryAdapter = ({
  client,
  shelf,
}: {
  client: QuarryClient;
  shelf: string;
}): SearchAdapter<
  QuarryClient,
  Pick<QuarryQuery, "fuzzy">,
  QuarryAnswer["records"][number],
  QuarryAnswer
> => ({
  name: "quarry",
  native: client,
  fingerprint: () => shelf,
  reservedOptions: RESERVED_OPTIONS,
  search: async (request, { signal }) => {
    if (request.page.size > MAX_PAGE_SIZE) {
      throw new ScoutError({
        code: "unsupported-feature",
        message: `Quarry returns at most ${MAX_PAGE_SIZE} records a page.`,
      });
    }

    const [order, ...others] = request.sort?.by ?? [];

    if (others.length > 0) {
      throw new ScoutError({
        code: "unsupported-feature",
        message: "Quarry orders by one field.",
      });
    }

    const markers = createHighlightMarkers();

    const query: QuarryQuery = {
      ...request.provider,
      shelf,
      text: request.query,
      fields: request.searchable,
      page: request.page.current - 1,
      pageSize: request.page.size,
    };

    if (request.filter !== null) {
      query.filter = getFilter(request.filter, false);
    }

    if (order !== undefined) {
      query.orderBy = {
        field: order.field,
        descending: order.direction === "desc",
      };
    }

    if (request.facets.length > 0) {
      query.facets = request.facets;
    }

    if (request.highlights.length > 0) {
      query.mark = { fields: request.highlights, ...markers };
    }

    const answer = await client.query(query, { signal });

    return {
      hits: answer.records.map((native) => ({
        document: native.record,
        highlights: Object.fromEntries(
          Object.entries(native.marked).map(([field, text]) => [
            field,
            [
              {
                path: [field],
                parts: splitHighlight(text, markers),
                truncated: false,
              },
            ],
          ]),
        ),
        native,
      })),
      total: {
        value: answer.found,
        accuracy: answer.isCapped ? "lower-bound" : "exact",
        scope: "matches",
      },
      facets: Object.fromEntries(
        Object.entries(answer.facets).map(([field, facet]) => [
          field,
          {
            values: facet.values,
            exhaustive: !facet.hasMore,
            native: facet,
          },
        ]),
      ),
      took: answer.milliseconds,
      native: answer,
    };
  },
});

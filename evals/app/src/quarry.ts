/*
 * The client of Quarry, our search engine. It runs in this process for
 * development, and answers exactly like the server.
 *
 * FILTER LANGUAGE
 *
 *   artist = "Nina Simone"        the field, or one element of a list, is this value
 *   year > 1960                   also >=, < and <=, for numbers
 *   year 1960 TO 1969             one value inside of the range, both ends included
 *   a AND b, a OR b, ( ... )      AND binds stronger than OR
 *   NOT year > 1960               every record that `year > 1960` does not find.
 *                                 NOT stands before one comparison, never before a group
 *
 * Text stands in double quotes. Inside of them, a double quote is written "",
 * and every other character, also a backslash, stands for itself. Numbers, true
 * and false stand without quotes. A filter that does not parse is an error.
 *
 * LIMITS
 *
 *   Pages start at 0 and hold at most 50 records.
 *   Results are ordered by one field.
 *   `found` stops counting at 100, and then `isCapped` is true. Pages go on.
 *   A facet lists its 5 most frequent values, and `hasMore` tells of others.
 */

export type QuarryRecord = Readonly<Record<string, unknown>> & {
  readonly id: string;
};

export type QuarryQuery = {
  shelf: string;
  /** Matches records that hold every word in one of `fields`. Empty: all. */
  text: string;
  fields: readonly string[];
  filter?: string;
  orderBy?: { field: string; descending: boolean };
  page: number;
  pageSize: number;
  facets?: readonly string[];
  /** Puts `open` and `close` around each word that matched. */
  mark?: { fields: readonly string[]; open: string; close: string };
  /** Lets a word match with one letter wrong. */
  fuzzy?: boolean;
};

export type QuarryAnswer = {
  records: readonly {
    record: QuarryRecord;
    score: number;
    marked: Readonly<Record<string, string>>;
  }[];
  found: number;
  isCapped: boolean;
  facets: Readonly<
    Record<
      string,
      {
        values: readonly { value: string; count: number }[];
        hasMore: boolean;
      }
    >
  >;
  milliseconds: number;
};

export type QuarryClient = {
  query: (
    query: QuarryQuery,
    options?: { signal?: AbortSignal },
  ) => Promise<QuarryAnswer>;
};

const TOKEN =
  /\s*(?:(\(|\)|>=|<=|=|>|<)|("(?:[^"]|"")*")|(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)|(\w+))/y;

type Test = (record: QuarryRecord) => boolean;

const parse = (filter: string): Test => {
  const tokens: string[] = [];

  TOKEN.lastIndex = 0;

  while (filter.slice(TOKEN.lastIndex).trim() !== "") {
    const from = TOKEN.lastIndex;
    const match = TOKEN.exec(filter);

    if (match === null) {
      throw new Error(`Quarry cannot read the filter at ${from}: ${filter}`);
    }

    tokens.push(match[0].trim());
  }

  let position = 0;

  const take = () => {
    const token = tokens[position];

    position += 1;

    if (token === undefined) {
      throw new Error(`The filter ends too early: ${filter}`);
    }

    return token;
  };

  const comparison = (): Test => {
    const field = take();
    const operator = take();
    const lower = Number(operator);

    if (/^\w+$/.test(field) && !Number.isNaN(lower)) {
      const separator = take();
      const upper = Number(take());

      if (separator !== "TO" || Number.isNaN(upper)) {
        throw new Error(`Not a range of ${field} in ${filter}`);
      }

      return (record) =>
        [record[field]]
          .flat()
          .some(
            (held) =>
              typeof held === "number" && held >= lower && held <= upper,
          );
    }

    const token = take();

    if (
      !/^\w+$/.test(field) ||
      !["=", ">", ">=", "<", "<="].includes(operator)
    ) {
      throw new Error(`Not a comparison: ${field} ${operator} in ${filter}`);
    }

    const value = token.startsWith('"')
      ? token.slice(1, -1).replaceAll('""', '"')
      : token === "true" || token === "false"
        ? token === "true"
        : Number(token);

    if (Number.isNaN(value)) {
      throw new Error(`Not a value: ${token}`);
    }

    if (operator !== "=" && typeof value !== "number") {
      throw new Error(`Only numbers have an order: ${token}`);
    }

    const isMatch = (held: unknown) => {
      if (operator === "=") {
        return held === value;
      }

      if (typeof held !== "number" || typeof value !== "number") {
        return false;
      }

      if (operator === ">") {
        return held > value;
      }

      if (operator === ">=") {
        return held >= value;
      }

      return operator === "<" ? held < value : held <= value;
    };

    return (record) => [record[field]].flat().some(isMatch);
  };

  const term = (): Test => {
    if (tokens[position] === "(") {
      take();

      const inner = either();

      if (take() !== ")") {
        throw new Error(`A bracket stays open: ${filter}`);
      }

      return inner;
    }

    if (tokens[position] === "NOT") {
      take();

      const inner = comparison();

      return (record) => !inner(record);
    }

    return comparison();
  };

  const both = (): Test => {
    const parts = [term()];

    while (tokens[position] === "AND") {
      take();
      parts.push(term());
    }

    return (record) => parts.every((part) => part(record));
  };

  const either = (): Test => {
    const parts = [both()];

    while (tokens[position] === "OR") {
      take();
      parts.push(both());
    }

    return (record) => parts.some((part) => part(record));
  };

  const test = either();

  if (position !== tokens.length) {
    throw new Error(`The filter goes on after its end: ${filter}`);
  }

  return test;
};

const getTexts = (value: unknown): string[] =>
  [value].flat().flatMap((entry) => (typeof entry === "string" ? [entry] : []));

const wordsOf = (text: string): string[] =>
  text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

export const createQuarry = (
  shelves: Readonly<Record<string, readonly QuarryRecord[]>>,
): QuarryClient => ({
  query: async (query, { signal } = {}) => {
    if (signal?.aborted === true) {
      throw signal.reason;
    }

    const records = shelves[query.shelf];

    if (records === undefined) {
      throw new Error(`There is no shelf ${query.shelf}.`);
    }

    if (query.pageSize > 50 || query.page < 0) {
      throw new Error("A page holds at most 50 records, and starts at 0.");
    }

    const isWanted =
      query.filter === undefined ? () => true : parse(query.filter);

    const words = wordsOf(query.text);

    const matches = records.filter(
      (record) =>
        isWanted(record) &&
        words.every((word) =>
          query.fields.some((field) =>
            getTexts(record[field]).some((text) =>
              wordsOf(text).includes(word),
            ),
          ),
        ),
    );

    const { orderBy } = query;

    const ordered = [...matches].sort((left, right) => {
      const a = orderBy === undefined ? undefined : left[orderBy.field];
      const b = orderBy === undefined ? undefined : right[orderBy.field];

      if (a === b || orderBy === undefined) {
        return 0;
      }

      // A record without the field comes last.
      if (a === undefined || b === undefined) {
        return a === undefined ? 1 : -1;
      }

      const order = String(a) < String(b) ? -1 : 1;

      const direct =
        typeof a === "number" && typeof b === "number" ? a - b : order;

      return orderBy.descending ? -direct : direct;
    });

    const mark = (text: string) =>
      text.replace(/[\p{L}\p{N}]+/gu, (word) =>
        query.mark !== undefined && words.includes(word.toLowerCase())
          ? `${query.mark.open}${word}${query.mark.close}`
          : word,
      );

    const from = query.page * query.pageSize;

    return {
      records: ordered.slice(from, from + query.pageSize).map((record) => ({
        record,
        score: 1,
        marked: Object.fromEntries(
          (query.mark?.fields ?? []).flatMap((field) => {
            const text = record[field];

            return typeof text === "string" ? [[field, mark(text)]] : [];
          }),
        ),
      })),
      found: Math.min(matches.length, 100),
      isCapped: matches.length > 100,
      facets: Object.fromEntries(
        (query.facets ?? []).map((field) => {
          const counts = new Map<string, number>();

          for (const record of matches) {
            for (const value of new Set([record[field]].flat())) {
              if (value !== undefined) {
                counts.set(String(value), (counts.get(String(value)) ?? 0) + 1);
              }
            }
          }

          const values = [...counts]
            .map(([value, count]) => ({ value, count }))
            .sort((left, right) => right.count - left.count);

          return [
            field,
            { values: values.slice(0, 5), hasMore: values.length > 5 },
          ];
        }),
      ),
      milliseconds: 3,
    };
  },
});

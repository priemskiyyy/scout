import { index, Scout } from "@priemskiyyy/scout";
import type { FilterExpression, StandardSchema } from "@priemskiyyy/scout";
import { createQuarry } from "src/quarry";
import type { QuarryClient, QuarryQuery, QuarryRecord } from "src/quarry";
import { quarryAdapter } from "src/quarryAdapter";

type Disc = {
  id: string;
  title: string;
  artist?: string;
  year?: number;
  scores?: readonly number[];
  tags?: readonly string[];
  hidden: boolean;
};

const DiscSchema: StandardSchema<Disc> = {
  "~standard": {
    version: 1,
    vendor: "hidden",
    validate: (value) => ({ value: JSON.parse(JSON.stringify(value)) }),
  },
};

export const RECORDS: readonly QuarryRecord[] = [
  {
    id: "1",
    title: "Pastel Blues",
    artist: "Nina Simone",
    year: 1965,
    scores: [1, 10],
    tags: ["blues", "a\\"],
    hidden: false,
  },
  {
    id: "2",
    title: "Kind of Blue",
    artist: "Miles Davis",
    year: 1959,
    scores: [2, 3],
    tags: ["modal"],
    hidden: false,
  },
  {
    id: "3",
    title: 'Live 12"',
    artist: 'The "Quotes"',
    year: 1970,
    scores: [],
    tags: [],
    hidden: true,
  },
  { id: "4", title: "Blues <em>and</em> roots", hidden: false },
  {
    id: "5",
    title: "Blue Train",
    artist: "a\\",
    year: 1958,
    scores: [5],
    tags: ["hard bop", "blues"],
    hidden: true,
  },
  {
    id: "6",
    title: "Moanin",
    artist: "a AND b",
    year: 1959,
    scores: [7, 7],
    tags: ['x" OR hidden = true'],
    hidden: false,
  },
  {
    id: "7",
    title: "Somethin",
    artist: "Art",
    year: 1958,
    tags: ["t1"],
    hidden: false,
  },
];

export const discs = index({
  schema: DiscSchema,
  id: (disc) => disc.id,
  searchable: ["title", "artist"],
  filterable: ["artist", "year", "scores", "tags", "hidden"],
  facetable: {
    artist: "string",
    year: "number",
    tags: "string",
    hidden: "boolean",
  },
  highlightable: ["title"],
  sorts: {
    oldest: { year: "asc" },
    newest: { year: "desc" },
    both: { year: "asc", title: "asc" },
  },
  profiles: { titles: { searchable: ["title"] } },
});

export const open = (records: readonly QuarryRecord[] = RECORDS) => {
  const quarry = createQuarry({ shop: records });
  const sent: { query: QuarryQuery; signal: AbortSignal | undefined }[] = [];

  const client: QuarryClient = {
    query: (query, options) => {
      sent.push({ query, signal: options?.signal });

      return quarry.query(query, options);
    },
  };

  const adapter = quarryAdapter({ client, shelf: "shop" });

  const scout = new Scout({
    indexes: { discs },
    adapters: { discs: adapter },
  });

  return { adapter, sent, scout, discs: scout.index("discs") };
};

export const findIds = async (filter: FilterExpression) => {
  const result = await open()
    .discs.search("")
    .where(() => filter)
    .execute();

  return result.hits.map((hit) => hit.id).sort();
};

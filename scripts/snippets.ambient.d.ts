// Names a documentation example may use without declaring them. They stand
// for the reader's own application, the configuration values a reader brings,
// and the library functions a short fragment leaves unimported.
import type { Orama } from "@orama/orama";
import type {
  AdapterFacet,
  AdapterSearchHit,
  AdapterSearchRequest,
  FilterOperator as ScoutFilterOperator,
  HighlightPart,
  IndexDeclaration,
  IndexShapeOf,
  index as scoutIndex,
  Scout as ScoutClass,
  ScoutError,
  SearchBuilder,
  SearchFacet,
  SearchIndex,
  SearchTotal as ScoutSearchTotal,
} from "@priemskiyyy/scout";
import type {
  flattenHits as scoutFlattenHits,
  infiniteQueryOptions as scoutInfiniteQueryOptions,
  queryOptions as scoutQueryOptions,
} from "@priemskiyyy/scout-tanstack-query";
import type {
  TypesenseSearchAdapter,
  typesense as scoutTypesense,
} from "@priemskiyyy/scout-typesense";
import type {
  InfiniteData,
  QueryClient as QueryClientClass,
  UseInfiniteQueryResult,
  useInfiniteQuery as reactUseInfiniteQuery,
  useQuery as reactUseQuery,
} from "@tanstack/react-query";
import type MiniSearchClass from "minisearch";
import type { useState as reactUseState } from "react";
import type { SearchClient as TypesenseClient } from "typesense";
import type { z } from "zod";

type ProductFields = {
  id: z.ZodString;
  name: z.ZodString;
  brand: z.ZodString;
  price: z.ZodNumber;
  inStock: z.ZodBoolean;
  tags: z.ZodArray<z.ZodString>;
};

// Each adapter's README names the fields its engine stores, so the schema
// those pages share holds every one of them.
type CatalogueFields = ProductFields & {
  objectID: z.ZodString;
  _id: z.ZodString;
  title: z.ZodString;
  description: z.ZodString;
  category: z.ZodString;
};

type Catalogue = z.infer<z.ZodObject<CatalogueFields>>;

type ProductDeclaration = IndexDeclaration<
  z.infer<z.ZodObject<ProductFields>>,
  "brand" | "price" | "inStock" | "tags",
  "brand" | "tags",
  "name",
  "relevance" | "priceAsc",
  "default" | "autocomplete"
>;

type ProductShape = IndexShapeOf<ProductDeclaration, TypesenseSearchAdapter>;

type ProductIndex = SearchIndex<ProductShape>;

type ProductSearch = SearchBuilder<ProductShape, "brand", "name">;

type ProductResult = Awaited<ReturnType<ProductSearch["execute"]>>;

declare global {
  type Product = z.infer<z.ZodObject<ProductFields>>;
  type SearchTotal = ScoutSearchTotal;
  type FilterOperator = ScoutFilterOperator;

  const Product: z.ZodObject<ProductFields>;
  const ProductSchema: z.ZodObject<CatalogueFields>;
  const productSchema: z.ZodObject<CatalogueFields>;
  const documents: Catalogue[];

  /**
   * The pages call the products declaration and the handle `scout.index`
   * returns for it by the same name, so the stand-in is both.
   */
  const products: ProductDeclaration & ProductIndex;
  const orders: IndexDeclaration<
    { id: string; total: number },
    never,
    never,
    never,
    "relevance",
    "default"
  >;

  /** Handles on engines that refuse facets or highlights. */
  const localProducts: ProductIndex;
  const miniProducts: ProductIndex;
  const minisearchBacked: ProductIndex;

  const scout: ScoutClass<
    { products: ProductDeclaration },
    { products: TypesenseSearchAdapter }
  >;
  const base: SearchBuilder<ProductShape>;
  const search: ProductSearch;
  const result: ProductResult;
  const hits: ProductResult["hits"];
  const parts: readonly HighlightPart[];
  const query: UseInfiniteQueryResult<InfiniteData<ProductResult, number>>;
  const focusedId: string | null;
  const definition: {
    schema: z.ZodObject<ProductFields>;
    id: (product: Product) => string;
    searchable: ["name", "brand"];
  };
  const text: string;
  const debounced: string;
  const signal: AbortSignal;
  const selectedBrand: string | null;
  const brands: string[];
  const maxPrice: number | null;

  const client: TypesenseClient;
  const nodes: ConstructorParameters<typeof TypesenseClient>[0]["nodes"];
  const catalogue: MiniSearchClass<Catalogue>;
  const catalogueVersion: number;
  let revision: number;
  const db: Orama<{
    name: "string";
    description: "string";
    brand: "enum";
    price: "number";
    inStock: "boolean";
  }>;
  const queryClient: QueryClientClass;
  const session: { token: string };
  const renderBrands: (result: {
    facets: { brand: SearchFacet<string> };
  }) => void;
  const renderWithoutFacets: () => void;
  const reportSchemaDrift: (error: ScoutError) => void;

  /** The engine the writing-an-adapter page builds an adapter for. */
  type EngineHit = { source: unknown; snippets: Record<string, string> };
  type EngineResponse = {
    hits: EngineHit[];
    count: number;
    countIsEstimate: boolean;
    took?: number;
  };
  type EngineParameters = {
    q: string;
    filter?: string;
    sort?: string;
    page: number;
    per_page: number;
    typo_tolerance?: number;
  };
  type EngineSearchOptions = Omit<
    EngineParameters,
    "q" | "filter" | "sort" | "page" | "per_page"
  >;
  type EngineClient = {
    search: (
      collection: string,
      parameters: EngineParameters,
      options: { signal?: AbortSignal },
    ) => Promise<EngineResponse>;
  };
  type EngineAdapterOptions = { client: EngineClient; collection: string };

  const MAX_PAGE_SIZE: number;
  const RESERVED_OPTIONS: string[];
  const getSearchParameters: (
    request: AdapterSearchRequest<EngineSearchOptions>,
  ) => EngineParameters;
  const getHitsFromResponse: (
    response: EngineResponse,
  ) => AdapterSearchHit<EngineHit>[];
  const getTotalEntriesCountFromResponse: (
    response: EngineResponse,
  ) => ScoutSearchTotal;
  const getFacetsFromResponse: (
    response: EngineResponse,
  ) => Record<string, AdapterFacet>;

  /** Configuration a reader brings, which an example never carries. */
  const SEARCH_ONLY_API_KEY: string;
  const searchOnlyApiKey: string;
  const searchOnlyKey: string;
  const searchKey: string;
  const appId: string;
  const apiKey: string;
  const host: string;
  const node: string;
  const uri: string;

  const index: typeof scoutIndex;
  const Scout: typeof ScoutClass;
  const SearchClient: typeof TypesenseClient;
  const QueryClient: typeof QueryClientClass;
  const typesense: typeof scoutTypesense;
  const queryOptions: typeof scoutQueryOptions;
  const infiniteQueryOptions: typeof scoutInfiniteQueryOptions;
  const flattenHits: typeof scoutFlattenHits;
  const useQuery: typeof reactUseQuery;
  const useInfiniteQuery: typeof reactUseInfiniteQuery;
  const useState: typeof reactUseState;
}

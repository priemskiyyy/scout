import type { Scout } from "@priemskiyyy/scout";
import type { TypesenseSearchAdapter } from "@priemskiyyy/scout-typesense";
import type { products } from "src/products";

export declare const scout: Scout<
  { products: typeof products },
  { products: TypesenseSearchAdapter }
>;

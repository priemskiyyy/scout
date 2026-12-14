import type { IndexDeclaration } from "@priemskiyyy/scout";
import type { z } from "zod";

export declare const Product: z.ZodObject<{
  id: z.ZodString;
  name: z.ZodString;
  brand: z.ZodString;
  price: z.ZodNumber;
  inStock: z.ZodBoolean;
  tags: z.ZodArray<z.ZodString>;
}>;

export type Product = z.infer<typeof Product>;

export declare const products: IndexDeclaration<
  Product,
  "brand" | "price" | "inStock" | "tags",
  "brand" | "tags",
  "name",
  "relevance" | "priceAsc" | "priceDesc",
  "default" | "autocomplete"
>;

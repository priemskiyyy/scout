import type { ProductSchema } from "examples/shared/outpost/constants/productSchema";
import type { z } from "zod";

export type Product = z.infer<typeof ProductSchema>;

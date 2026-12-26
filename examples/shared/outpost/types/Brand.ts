import type { BrandSchema } from "examples/shared/outpost/constants/productSchema";
import type { z } from "zod";

export type Brand = z.infer<typeof BrandSchema>;

import type { CategorySchema } from "examples/shared/outpost/constants/productSchema";
import type { z } from "zod";

export type Category = z.infer<typeof CategorySchema>;

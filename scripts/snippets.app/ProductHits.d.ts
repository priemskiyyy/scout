import type { ReactNode } from "react";

type ProductHitsProps = {
  result: { hits: readonly { id: string }[] } | undefined;
};

export declare const ProductHits: (props: ProductHitsProps) => ReactNode;

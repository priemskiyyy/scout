import { testAgainstTruth } from "@priemskiyyy/scout-oracle";
import type { OracleDocument } from "@priemskiyyy/scout-oracle";
import MiniSearch from "minisearch";

import { minisearch } from "src/minisearch";

testAgainstTruth({
  name: "minisearch",
  createAdapter: (documents) => {
    const index = new MiniSearch<OracleDocument>({
      fields: ["name"],
      storeFields: ["name", "str", "strs", "num", "nums", "flag", "flags"],
    });

    index.addAll(documents);

    return minisearch({
      index,
      wildcard: MiniSearch.wildcard,
      revision: () => 1,
    });
  },
});

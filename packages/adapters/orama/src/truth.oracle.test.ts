import { create, insert, search } from "@orama/orama";
import { testAgainstTruth } from "@priemskiyyy/scout-oracle";

import { orama } from "src/orama";

testAgainstTruth({
  name: "orama",
  // Orama refuses a list, because it cannot compare one by value. Its facets
  // count a missing property too, which the README names.
  fields: ["str", "num", "flag"],
  createAdapter: async (documents) => {
    const db = create({
      schema: {
        name: "string",
        str: "enum",
        num: "number",
        flag: "boolean",
      },
    });

    for (const { id, name, ...fields } of documents) {
      await insert(db, { id, name, ...fields });
    }

    return orama({ db, search, revision: () => 1 });
  },
});

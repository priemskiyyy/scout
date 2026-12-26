import { testAgainstTruth } from "@priemskiyyy/scout-oracle";
import Fuse from "fuse.js";

import { fuse } from "src/fuse";

testAgainstTruth({
  name: "fuse",
  createAdapter: (documents) =>
    fuse({ index: new Fuse(documents, { keys: ["name"] }), revision: () => 1 }),
});

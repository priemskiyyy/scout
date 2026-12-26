import { expect, test } from "vitest";

import { createQuarry } from "src/quarry";

test("Quarry finds what its language says", async () => {
  const quarry = createQuarry({
    jazz: [
      { id: "1", title: "Pastel Blues", year: 1965 },
      { id: "2", title: 'Live 12"' },
    ],
  });

  const ask = async (filter: string) => {
    const answer = await quarry.query({
      shelf: "jazz",
      text: "",
      fields: ["title"],
      filter,
      page: 0,
      pageSize: 10,
    });

    return answer.records.map(({ record }) => record.id);
  };

  expect(await ask("NOT year > 1960")).toEqual(["2"]);
  expect(await ask('title = "Live 12"""')).toEqual(["2"]);
});

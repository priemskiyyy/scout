import type { MockSearchResponse } from "@priemskiyyy/scout/mock";
import { QueryClient, QueryObserver } from "@tanstack/query-core";
import { expect, test } from "vitest";

import { products } from "src/products.fixture";
import { queryOptions } from "src/queryOptions";

// Somebody types while an engine that is slow, and in no order, still answers.
// The last text is the first one again, which must not show the old answer
// twice or wait for ever.
const TEXTS = ["bo", "boot", "bo"];

type Step = "type" | "answer 0" | "answer 1" | "answer 2";

// Every order in which the texts are typed and each search is answered at most
// once, after it was asked.
const getStories = (
  story: readonly Step[],
  typed: number,
): readonly (readonly Step[])[] => {
  const steps: Step[] = [];

  if (typed < TEXTS.length - 1) {
    steps.push("type");
  }

  for (const [position, step] of (
    ["answer 0", "answer 1", "answer 2"] satisfies Step[]
  ).entries()) {
    if (position <= typed && !story.includes(step)) {
      steps.push(step);
    }
  }

  return [
    story,
    ...steps.flatMap((step) =>
      getStories([...story, step], typed + Number(step === "type")),
    ),
  ];
};

const getAnswer = (text: string): MockSearchResponse => ({
  hits: [
    {
      document: { id: text, name: text, brand: "Nike", price: 1 },
      highlights: {},
      native: { score: 1 },
    },
  ],
  total: { value: 1, accuracy: "exact", scope: "matches" },
  facets: {},
  took: null,
  native: { raw: true },
});

const wait = () => new Promise((resolve) => setTimeout(resolve, 0));

const play = async (story: readonly Step[]) => {
  const { mock, search } = products({ hold: true });
  const client = new QueryClient();
  const getOptions = (text: string) => queryOptions(search.query(text));

  const observer = new QueryObserver(client, getOptions(TEXTS[0] ?? ""));
  const wrong: string[] = [];
  let typed = 0;

  const unsubscribe = observer.subscribe((result) => {
    const shown = result.data?.hits[0]?.document.name;

    if (shown !== undefined && shown !== TEXTS[typed]) {
      wrong.push(shown);
    }
  });

  await wait();

  for (const step of story) {
    if (step === "type") {
      typed += 1;
      observer.setOptions(getOptions(TEXTS[typed] ?? ""));
    } else {
      const position = Number(step.slice(-1));

      mock.requests[position]?.settle(getAnswer(TEXTS[position] ?? ""));
    }

    await wait();
  }

  const running = mock.requests.filter((request) => !request.aborted());

  unsubscribe();
  client.clear();

  return { wrong, asked: mock.requests.length, running: running.length };
};

test("an answer to an old search never shows up, in whatever order they come", async () => {
  const stories = getStories([], 0);

  expect(stories).toHaveLength(46);

  await Promise.all(
    stories.map(async (story) => {
      const { wrong, asked } = await play(story);
      const typed = story.filter((step) => step === "type").length;

      expect({ story, wrong }).toEqual({ story, wrong: [] });
      // One request for each text at most, and no other when it is slow.
      expect(asked).toBeLessThanOrEqual(typed + 1);
    }),
  );
});

test("each search that was typed over is stopped on the wire", async () => {
  const { running, asked } = await play(["type", "type"]);

  expect({ running, asked }).toEqual({ running: 1, asked: 3 });
});

import { expect, test } from "vitest";

import { product } from "src/utils/internal/testSchema.fixture";
import {
  createTestScout,
  getAnswer,
} from "src/utils/internal/testScout.fixture";
import { ScoutError } from "src/utils/ScoutError";

// Two searches run at once on an engine that ignores every signal, and each
// short story of what can happen to them is played. `SCOUT_DEPTH=6` plays
// longer ones.
const DEPTH = Number(process.env["SCOUT_DEPTH"] ?? 4);

type Step =
  | "answer first"
  | "answer second"
  | "fail first"
  | "abort first"
  | "dispose"
  | "wait";

const STEPS: readonly Step[] = [
  "answer first",
  "answer second",
  "fail first",
  "abort first",
  "dispose",
  // The callers get to see what has happened so far.
  "wait",
];

type Outcome = "result" | "provider" | "aborted" | "disposed" | "open";

const getStories = (depth: number): readonly (readonly Step[])[] => {
  if (depth === 0) {
    return [[]];
  }

  return getStories(depth - 1).flatMap((story) =>
    STEPS.map((step) => [...story, step]),
  );
};

// What the docs promise: disposal beats an abort, an abort beats an answer that
// nobody has seen yet, the first answer counts, and what was seen stays.
const getPromised = (story: readonly Step[], search: "first" | "second") => {
  let seen: Outcome = "open";
  let answer: Outcome = "open";
  let isAborted = false;
  let isDisposed = false;

  for (const step of [...story, "wait"]) {
    if (step === "abort first" && search === "first") {
      isAborted = true;
    }

    if (step === "dispose") {
      isDisposed = true;
    }

    if (step === `answer ${search}` && answer === "open") {
      answer = "result";
    }

    if (step === `fail ${search}` && answer === "open") {
      answer = "provider";
    }

    if (step !== "wait" || seen !== "open") {
      continue;
    }

    if (isDisposed) {
      seen = "disposed";
    } else if (isAborted) {
      seen = "aborted";
    } else {
      seen = answer;
    }
  }

  return seen;
};

const play = async (story: readonly Step[]) => {
  const { scout, mock, products } = createTestScout({
    hold: true,
    ignoreSignal: true,
  });

  const caller = new AbortController();
  const outcomes: Outcome[] = ["open", "open"];
  let changes = 0;

  for (const [position, signal] of [caller.signal, undefined].entries()) {
    const settle = (outcome: Outcome) => {
      outcomes[position] = outcome;
      changes += 1;
    };

    products
      .search(position === 0 ? "first" : "second")
      .execute(signal === undefined ? {} : { signal })
      .then(
        (result) => {
          expect(result.hits[0]?.id).toBe(String(position));
          settle("result");
        },
        (error: unknown) => {
          if (
            error instanceof ScoutError &&
            (error.code === "aborted" ||
              error.code === "disposed" ||
              error.code === "provider")
          ) {
            settle(error.code);
          }
        },
      );
  }

  const [first, second] = mock.requests;

  const wait = () => new Promise((resolve) => setImmediate(resolve));

  for (const step of [...story, "wait"]) {
    if (step === "answer first") {
      first?.settle(getAnswer([product({ id: "0" })])());
    }

    if (step === "answer second") {
      second?.settle(getAnswer([product({ id: "1" })])());
    }

    if (step === "fail first") {
      first?.fail(new Error("The engine is gone."));
    }

    if (step === "abort first") {
      caller.abort();
    }

    if (step === "dispose") {
      scout.dispose();
    }

    if (step === "wait") {
      await wait();
    }
  }

  return { outcomes, changes };
};

test(
  `every story of ${DEPTH} steps ends as the docs promise`,
  async () => {
    const stories = getStories(DEPTH);

    expect(stories).toHaveLength(STEPS.length ** DEPTH);

    for (const story of stories) {
      const promised = [
        getPromised(story, "first"),
        getPromised(story, "second"),
      ];

      const { outcomes, changes } = await play(story);

      expect({ story, outcomes, changes }).toEqual({
        story,
        outcomes: promised,
        changes: promised.filter((outcome) => outcome !== "open").length,
      });
    }
  },
  20_000 + STEPS.length ** DEPTH * 5,
);

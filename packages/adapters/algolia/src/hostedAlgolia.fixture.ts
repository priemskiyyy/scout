import type { IndexSettings } from "algoliasearch";
import { algoliasearch } from "algoliasearch";
import { expect, vi } from "vitest";

// Algolia is hosted only, so this needs an application of your own:
// `ALGOLIA_APP_ID=… ALGOLIA_API_KEY=… pnpm test:algolia`, with a key that may
// search, add objects, edit settings and delete indices.
export const client = algoliasearch(
  process.env["ALGOLIA_APP_ID"] ?? "",
  process.env["ALGOLIA_API_KEY"] ?? "",
);

/** A run that was cut off leaves its indices, so every run has names of its own. */
export const getHostedName = (name: string) =>
  `scout_test_${Date.now().toString(36)}_${name}`;

const setSettings = async (indexName: string, indexSettings: IndexSettings) => {
  const { taskID } = await client.setSettings({ indexName, indexSettings });

  await client.waitForTask({ indexName, taskID });
};

/**
 * An index and one replica for each sort, all with the same settings. The
 * documents come first: a replica that is attached before them sometimes stays
 * empty.
 */
export const createHostedIndex = async (
  indexName: string,
  settings: IndexSettings,
  sorts: Readonly<Record<string, string>>,
  objects: readonly Record<string, unknown>[],
) => {
  const replicas = Object.keys(sorts).map((name) => `${indexName}_${name}`);

  await setSettings(indexName, settings);

  await client.saveObjects({
    indexName,
    objects: [...objects],
    waitForTasks: true,
  });

  await setSettings(indexName, { replicas });

  await Promise.all(
    Object.entries(sorts).map(([name, order]) =>
      setSettings(`${indexName}_${name}`, { ...settings, ranking: [order] }),
    ),
  );

  // The tasks are done before the replicas have the documents.
  await vi.waitFor(
    async () => {
      const { results } = await client.searchForHits({
        requests: replicas.map((replica) => ({ indexName: replica })),
      });

      expect(results.map(({ nbHits }) => nbHits)).toEqual(
        replicas.map(() => objects.length),
      );
    },
    { timeout: 60_000, interval: 500 },
  );
};

/** A replica can be deleted once its primary is gone. */
export const deleteHostedIndex = async (
  indexName: string,
  sorts: readonly string[],
) => {
  const { taskID } = await client.deleteIndex({ indexName });

  await client.waitForTask({ indexName, taskID });

  await Promise.all(
    sorts.map(async (name) => {
      const replica = `${indexName}_${name}`;
      const task = await client.deleteIndex({ indexName: replica });

      await client.waitForTask({ indexName: replica, taskID: task.taskID });
    }),
  );
};

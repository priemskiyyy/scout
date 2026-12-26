import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ESLint } from "eslint";
import { workspace } from "./packages.mjs";

// Canon is a private package, so its rules come from a checkout of the owner: ASSAY_CANON=~/canon pnpm lint:canon

const checkout = process.env.ASSAY_CANON;

if (checkout === undefined) {
  console.error(
    "Set ASSAY_CANON to a built checkout of priemskiyyy/canon, for example ASSAY_CANON=~/canon pnpm lint:canon",
  );
  process.exit(1);
}

const entry = path.join(checkout, "packages/eslint-config/dist/configs.js");

if (!existsSync(entry)) {
  console.error(`${entry} does not exist. Build Canon first: pnpm build`);
  process.exit(1);
}

const { base, formatting, library, node, typeChecked, typescript } =
  await import(pathToFileURL(entry).href);

const sources = ["packages/**/src/**/*.{ts,tsx}"];

const eslint = new ESLint({
  cwd: workspace,
  // Its other fixes can change what a function does or says, so those are made by hand.
  fix: ({ ruleId }) =>
    process.argv.includes("--fix") &&
    ["import-x/order", "@typescript-eslint/array-type"].includes(ruleId),
  overrideConfigFile: true,
  overrideConfig: [
    {
      ignores: [
        "**/dist/**",
        "**/node_modules/**",
        ".artifacts/**",
        "docs/.vitepress/**",
        "scripts/snippets.*.d.ts",
        "scripts/snippets.app/**",
        // Wrong on purpose.
        "**/*.contracts.{ts,tsx}",
      ],
    },
    ...base,
    ...typescript(),
    ...typeChecked({ tsconfigRootDir: workspace, files: sources }),
    ...library({
      files: sources,
      entryPoints: [
        "packages/*/src/index.ts",
        "packages/{adapters,internal}/*/src/index.ts",
        "packages/internal/*/src/testing.ts",
        "packages/core/src/{adapter,mock,testing}.ts",
      ],
    }),
    ...node({ files: ["scripts/**/*.mjs", "evals/*.mjs", "*.config.js"] }),
    formatting,
    {
      // The ESLint of the repository owns these comments: AGENTS.md names each of them, and Canon has other rules for the same places.
      linterOptions: { reportUnusedDisableDirectives: "off" },
      rules: { "@eslint-community/eslint-comments/require-description": "off" },
    },
    {
      // They print what they found.
      files: ["scripts/**/*.mjs", "evals/*.mjs"],
      // The scope of the packages is priemskiyyy, and a quantifier inside of it reads worse.
      rules: { "no-console": "off", "regexp/prefer-quantifier": "off" },
    },
    {
      rules: {
        // A union ends in assertUnreachable, where the last member is known already.
        "@typescript-eslint/no-unnecessary-condition": "off",
        // A public type says what it is, and does not lean on the default of another one.
        "@typescript-eslint/no-unnecessary-type-arguments": "off",
        // The public API and an adapter's parts say what they take and return, or the packed types follow the code.
        "canon/no-unnecessary-type-annotations": "off",
        // A method signature is how a parameter stays bivariant, so that the client of an SDK fits a structural type.
        "@typescript-eslint/method-signature-style": "off",
        // The names were there before Canon, and `cache` or `partial` read well without a prefix.
        "@typescript-eslint/naming-convention": "off",
        // An index signature sits beside the named fields of what an engine answers.
        "@typescript-eslint/consistent-indexed-object-style": "off",
      },
    },
    {
      // Private helpers of one translation, with one caller each. `insideOr` is the name of a place in Algolia's grammar.
      files: [
        "packages/adapters/algolia/src/utils/*.ts",
        "packages/core/src/utils/splitHighlight.ts",
        "packages/internal/elastic-dsl/src/utils/getFacetsFromResponse.ts",
        "packages/adapters/meilisearch/src/utils/*.ts",
      ],
      rules: { "canon/no-boolean-parameters": "off" },
    },
    {
      // The instance is asked for a method that its structural type leaves out, and the answer is unknown until it is checked.
      files: [
        "packages/adapters/minisearch/src/utils/getStoredFieldsFromResult.ts",
      ],
      rules: { "@typescript-eslint/no-unsafe-call": "off" },
    },
    {
      // Orama's search is a function of its package, handed over as one.
      files: ["packages/adapters/orama/src/orama.ts"],
      rules: { "@typescript-eslint/unbound-method": "off" },
    },
    {
      // A rejection that nobody can act on is observed, so that it is not an unhandled one.
      files: [
        "packages/core/src/utils/internal/{executeSearch,validateDocument}.ts",
      ],
      rules: { "canon/no-swallowed-errors": "off" },
    },
    {
      // The reason of an abort is the caller's, and can be anything. It arrives as the cause of a ScoutError.
      files: ["packages/core/src/utils/internal/executeSearch.ts"],
      rules: { "@typescript-eslint/prefer-promise-reject-errors": "off" },
    },
    {
      // It sorts the keys that Object.keys has just made. toSorted is missing on older Hermes builds.
      files: ["packages/core/src/utils/internal/canonicalize.ts"],
      rules: { "canon/no-array-mutation": "off" },
    },
    {
      // The patterns are the grammar of the engine, as its documentation writes it.
      files: ["packages/adapters/*/src/utils/constants/filters.ts"],
      rules: { "regexp/prefer-w": "off", "regexp/use-ignore-case": "off" },
    },
    {
      // Two guards, one for each reason, read better than a chain that compares undefined.
      files: ["packages/adapters/fuse/src/utils/getHighlightPartsFromMatch.ts"],
      rules: { "@typescript-eslint/prefer-optional-chain": "off" },
    },
    {
      // Orama inserts at once into a database without asynchronous parts, and a disposed example has nobody left to tell.
      files: ["examples/**/*.{ts,tsx}"],
      rules: {
        "canon/no-swallowed-errors": "off",
        "canon/no-boolean-parameters": "off",
        "regexp/use-ignore-case": "off",
      },
    },
    {
      // The engine of the eval stands for one that nobody here wrote.
      files: ["evals/app/src/quarry.ts"],
      rules: {
        "no-nested-ternary": "off",
        "regexp/prefer-character-class": "off",
      },
    },
    {
      // They read files of this repository, and nothing that anybody sends.
      files: ["scripts/**/*.mjs", "evals/*.mjs"],
      rules: {
        "regexp/no-super-linear-backtracking": "off",
        "regexp/use-ignore-case": "off",
        "regexp/no-unused-capturing-group": "off",
      },
    },
    {
      files: ["**/*.test.{ts,tsx}", "**/*.fixture.ts"],
      rules: {
        // An untyped value comes from JSON.parse and from expect, because casts are not allowed.
        "@typescript-eslint/no-unsafe-argument": "off",
        "@typescript-eslint/no-unsafe-assignment": "off",
        "@typescript-eslint/no-unsafe-return": "off",
        "@typescript-eslint/no-unsafe-call": "off",
        // One await is one microtask, which some stories count.
        "@typescript-eslint/await-thenable": "off",
        "@typescript-eslint/no-base-to-string": "off",
        "@typescript-eslint/restrict-template-expressions": "off",
        "@typescript-eslint/unbound-method": "off",
        // What answers later is played by what answers at once, and a fake throws what its engine throws.
        "@typescript-eslint/require-await": "off",
        "@typescript-eslint/return-await": "off",
        "@typescript-eslint/no-floating-promises": "off",
        "@typescript-eslint/only-throw-error": "off",
        "@typescript-eslint/prefer-promise-reject-errors": "off",
        "no-promise-executor-return": "off",
        "canon/no-swallowed-errors": "off",
        "canon/no-boolean-parameters": "off",
        // They sort lists of their own, and split a text into its characters.
        "canon/no-array-mutation": "off",
        "@typescript-eslint/require-array-sort-compare": "off",
        "@typescript-eslint/no-misused-spread": "off",
        "regexp/no-unused-capturing-group": "off",
        // The wrong input is the test: `__proto__` as a name, a class without members, a date that is none.
        "no-proto": "off",
        "@typescript-eslint/no-extraneous-class": "off",
        "canon/no-ambiguous-date-parsing": "off",
      },
    },
  ],
});

const results = await eslint.lintFiles(["."]);

await ESLint.outputFixes(results);

const { format } = await eslint.loadFormatter("stylish");
const output = await format(results);

if (output !== "") {
  console.log(output);
}

if (
  results.some(
    ({ errorCount, warningCount }) => errorCount > 0 || warningCount > 0,
  )
) {
  process.exit(1);
}

console.log(`${results.length} files follow Canon.`);

// Compiles every `ts` and `tsx` fence in the documentation and the skills
// against the built packages, in strict mode, so an example cannot drift from
// the API it shows. Fences honour Intent's properties: `no-check` skips one,
// and `expect-error` or `expect-error=TS2322` passes one only when it fails,
// with those codes.
//
// Intent's validator cannot check the library's own API: it compiles each
// package's `src` without the `src/*` paths, so every export it sees is `any`.
// An example it rejects for that alone, such as one passing a library value to
// `assertNever`, carries `no-check` for Intent, and `<!-- snippet: check -->`
// on the line before keeps it checked here.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const workspace = fileURLToPath(new URL("..", import.meta.url));
const output = path.join(workspace, ".artifacts", "snippets");
const CHECK = "<!-- snippet: check -->";
const GROUPS = ["packages", "packages/adapters", "packages/internal"];
const EXPECT_ERROR = /^expect-error(?:="?(TS\d+(?:,TS\d+)*)"?)?$/;

// A fence opening with `// src/x.ts` is that module for every other fence of
// its page or skill, so they can import it.
const MODULE_HEADER = /^\/\/ ((?:[\w-]+\/)+[\w.-]+\.tsx?)$/;

const listPackages = (group) =>
  readdirSync(path.join(workspace, group))
    .filter((directory) =>
      existsSync(path.join(workspace, group, directory, "package.json")),
    )
    .map((directory) => path.join(group, directory));

const readManifest = (directory) =>
  JSON.parse(
    readFileSync(path.join(workspace, directory, "package.json"), "utf8"),
  );

const entryName = (packageName, subpath) => {
  if (subpath === ".") {
    return packageName;
  }

  return `${packageName}/${subpath.slice("./".length)}`;
};

// Every published entry, read from each package's own `exports`, so a new
// package is checked without being listed here.
const entries = Object.fromEntries(
  GROUPS.flatMap(listPackages).flatMap((directory) => {
    const manifest = readManifest(directory);

    return Object.entries(manifest.exports ?? {}).flatMap(
      ([subpath, target]) => {
        if (typeof target?.types !== "string") {
          return [];
        }

        return [
          [
            entryName(manifest.name, subpath),
            [path.join(directory, target.types)],
          ],
        ];
      },
    );
  }),
);

// Zod and the Vue, Solid and Svelte query bindings are installed only by the
// example apps, so fences that import them resolve them from there.
const exampleDependencies = Object.fromEntries(
  listPackages("examples").flatMap((directory) => {
    const manifest = readManifest(directory);

    return Object.keys({
      ...manifest.dependencies,
      ...manifest.devDependencies,
    }).flatMap((name) => {
      const installed = path.join(workspace, directory, "node_modules", name);

      if (existsSync(path.join(workspace, "node_modules", name))) {
        return [];
      }

      if (!existsSync(installed)) {
        return [];
      }

      return [[name, [realpathSync(installed)]]];
    });
  }),
);

const packagePaths = { ...exampleDependencies, ...entries };

const listMarkdown = (directory) =>
  readdirSync(path.join(workspace, directory), { withFileTypes: true }).flatMap(
    (entry) => {
      const relative = path.join(directory, entry.name);

      if (entry.isDirectory()) {
        const skipped = ["node_modules", "dist", ".vitepress", ".artifacts"];

        return skipped.includes(entry.name) ? [] : listMarkdown(relative);
      }

      return entry.name.endsWith(".md") ? [relative] : [];
    },
  );

const packageMarkdown = listMarkdown("packages");

const files = [
  "README.md",
  ...listMarkdown("docs"),
  ...packageMarkdown.filter((file) => file.endsWith("README.md")),
];

const skillFiles = packageMarkdown.filter((file) =>
  file.split(path.sep).includes("skills"),
);

const expectedErrors = (properties) => {
  const match = properties
    .map((property) => property.match(EXPECT_ERROR))
    .find((found) => found !== null);

  if (match === undefined) {
    return undefined;
  }

  return match[1]?.split(",") ?? [];
};

const readFences = (file) => {
  const lines = readFileSync(path.join(workspace, file), "utf8").split("\n");
  const fences = [];
  let open = null;

  for (const [index, line] of lines.entries()) {
    if (open === null) {
      const fence = line.match(/^```(tsx?)\b(.*)$/);

      if (fence === null) {
        continue;
      }

      const properties = fence[2].trim().split(/\s+/);

      const before = lines
        .slice(0, index)
        .findLast((text) => text.trim() !== "")
        ?.trim();

      open = {
        file,
        line: index + 1,
        extension: fence[1],
        skipped: properties.includes("no-check") && before !== CHECK,
        expectError: expectedErrors(properties),
        body: [],
      };
      continue;
    }

    if (line.startsWith("```")) {
      fences.push(open);
      open = null;
      continue;
    }

    open.body.push(line);
  }

  return fences;
};

const slug = (file) => file.replace(/[^a-zA-Z0-9]+/g, "_");

// The written file opens with one line naming the fence, so a diagnostic on
// its line n (from 0) sits on line `fence.line + n` of the markdown.
const writeFence = (directory, name, fence) => {
  const target = path.join(directory, name);

  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(
    target,
    `// ${fence.file}:${fence.line}\n${fence.body.join("\n")}\nexport {};\n`,
  );

  return { ...fence, path: target };
};

const writeFences = (directory, fences) => {
  const modules = new Set();

  return fences.flatMap((fence) => {
    const module = fence.body[0]?.match(MODULE_HEADER)?.[1];

    // A module a skipped fence shows still serves the fences that import it.
    if (module !== undefined && !modules.has(module)) {
      modules.add(module);

      const written = writeFence(directory, module, fence);

      if (fence.skipped) {
        return [];
      }

      return [written];
    }

    if (fence.skipped) {
      return [];
    }

    return [
      writeFence(
        directory,
        `${slug(fence.file)}__L${fence.line}.${fence.extension}`,
        fence,
      ),
    ];
  });
};

rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });

// Each page and each skill is one program, so a module one of its fences
// shows serves only its own examples.
const createProgram = (directory, markdown, ambient, appModules) => {
  const fences = markdown.flatMap(readFences);
  const snippets = writeFences(directory, fences);

  return {
    fences,
    snippets,
    rootNames: [...snippets.map((snippet) => snippet.path), ...ambient],
    paths: {
      ...packagePaths,
      "src/*": [
        path.join(path.relative(workspace, directory), "src", "*"),
        ...appModules,
      ],
    },
  };
};

const docsPrograms = files.map((file) =>
  createProgram(
    path.join(output, "docs", slug(file)),
    [file],
    [path.join(workspace, "scripts", "snippets.ambient.d.ts")],
    [],
  ),
);

// Skills import the application's modules from `src/...`: a skill's own fence
// when it shows the module, then the skill's own stand-ins in
// scripts/snippets.app/<skill>, then the shared ones in scripts/snippets.app.
const skills = Map.groupBy(skillFiles, (file) => {
  const parts = file.split(path.sep);

  return parts.slice(0, parts.indexOf("skills") + 2).join(path.sep);
});

const skillPrograms = [...skills].map(([skill, markdown]) =>
  createProgram(
    path.join(output, "skills", slug(skill)),
    markdown,
    [],
    [
      path.join("scripts", "snippets.app", path.basename(skill), "*"),
      path.join("scripts", "snippets.app", "*"),
    ],
  ),
);

const { options } = ts.convertCompilerOptionsFromJson(
  {
    target: "ES2022",
    lib: ["ES2022", "DOM", "DOM.Iterable"],
    module: "ESNext",
    moduleResolution: "Bundler",
    jsx: "react-jsx",
    strict: true,
    noUncheckedIndexedAccess: true,
    exactOptionalPropertyTypes: true,
    verbatimModuleSyntax: true,
    skipLibCheck: true,
    noEmit: true,
    types: ["node"],
  },
  workspace,
);

// Every program reads the same libraries and package types: parse them once.
const host = ts.createCompilerHost(options);
const parse = host.getSourceFile;
const parsed = new Map();

host.getSourceFile = (fileName, ...rest) => {
  if (!parsed.has(fileName)) {
    parsed.set(fileName, parse.call(host, fileName, ...rest));
  }

  return parsed.get(fileName);
};

const message = (diagnostic) =>
  `TS${diagnostic.code}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")}`;

const outcome = (codes) => {
  if (codes.length === 0) {
    return "it compiles";
  }

  return `it reported ${codes.join(", ")}`;
};

const compile = ({ snippets, rootNames, paths }) => {
  // Without a tsconfig there is no folder that a path could be relative to.
  const absolutePaths = Object.fromEntries(
    Object.entries(paths).map(([name, targets]) => [
      name,
      targets.map((target) => path.resolve(workspace, target)),
    ]),
  );

  const program = ts.createProgram({
    rootNames,
    options: { ...options, paths: absolutePaths },
    host,
  });

  const global = [
    ...program.getOptionsDiagnostics(),
    ...program.getGlobalDiagnostics(),
  ].map(message);

  return [
    ...global,
    ...snippets.flatMap((snippet) => {
      const sourceFile = program.getSourceFile(snippet.path);

      const diagnostics = [
        ...program.getSyntacticDiagnostics(sourceFile),
        ...program.getSemanticDiagnostics(sourceFile),
      ];

      if (snippet.expectError === undefined) {
        return diagnostics.map((diagnostic) => {
          const { line } = sourceFile.getLineAndCharacterOfPosition(
            diagnostic.start ?? 0,
          );

          return `${snippet.file}:${snippet.line + line} ${message(diagnostic)}`;
        });
      }

      const codes = [
        ...new Set(diagnostics.map((diagnostic) => `TS${diagnostic.code}`)),
      ];

      if (
        codes.length > 0 &&
        snippet.expectError.every((code) => codes.includes(code))
      ) {
        return [];
      }

      const expected = snippet.expectError.join(", ") || "an error";

      return [
        `${snippet.file}:${snippet.line} expected ${expected}, but ${outcome(codes)}.`,
      ];
    }),
  ];
};

const programs = [...docsPrograms, ...skillPrograms];

const findings = programs.flatMap(compile);
const checked = programs.flatMap((program) => program.snippets).length;

const skipped = programs
  .flatMap((program) => program.fences)
  .filter((fence) => fence.skipped).length;

if (findings.length > 0) {
  process.stderr.write(`${findings.join("\n")}\n`);
  process.stderr.write(`\nSome of the ${checked} snippets do not compile.\n`);
  process.exit(1);
}

process.stdout.write(
  `${checked} snippets compile across ${files.length + skillFiles.length} files, ${skillPrograms.flatMap((program) => program.snippets).length} of them in skills. ${skipped} no-check fences skipped.\n`,
);

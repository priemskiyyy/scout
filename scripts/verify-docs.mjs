import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { JSDOM } from "jsdom";
import { packages, workspace } from "./packages.mjs";

// What CONTRIBUTING.md asks of the documentation, and what VitePress does not check: the anchors of a link, a page that no menu leads to, and the README files outside of docs/.

const docs = path.join(workspace, "docs");
const output = path.join(docs, ".vitepress/dist");
const siteUrl = process.env.DOCS_SITE_URL;

const base =
  process.env.DOCS_BASE_PATH ??
  (siteUrl === undefined ? "/" : new URL(siteUrl).pathname);

// Everything is collected, so one run shows every mistake.
const findings = [];

const pages = readdirSync(docs, { recursive: true }).filter(
  (file) => file.endsWith(".md") && !file.startsWith(".vitepress"),
);

const readmes = [
  "README.md",
  "CONTRIBUTING.md",
  "AGENTS.md",
  "CHANGELOG.md",
  ...packages.map(({ directory }) => path.join(directory, "README.md")),
].filter((file) => existsSync(path.join(workspace, file)));

const sources = [...pages.map((page) => path.join("docs", page)), ...readmes];
const config = readFileSync(path.join(docs, ".vitepress/config.ts"), "utf8");
let links = 0;

for (const page of pages) {
  const markdown = readFileSync(path.join(docs, page), "utf8");

  const [, frontmatter = ""] = markdown.match(/^---\n([\s\S]*?)\n---\n/) ?? [];

  if (!/^description: "[^"\n]+"$/m.test(frontmatter)) {
    findings.push(`docs/${page}: no description in the frontmatter`);
  }

  const route = `/${page.replace(/\.md$/, "")}`;

  if (route !== "/index" && !config.includes(`link: "${route}"`)) {
    findings.push(`docs/${page}: no menu leads to it`);
  }
}

for (const source of sources) {
  const markdown = readFileSync(path.join(workspace, source), "utf8");
  // A link inside a fence is an example.
  const prose = markdown.replace(/```[\s\S]*?```/g, "");

  if (prose.includes("\u2014")) {
    findings.push(`${source}: an em dash`);
  }

  for (const [, target] of prose.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("#")) {
      continue;
    }

    links += 1;

    const [file] = target.split("#");

    if (!existsSync(path.resolve(workspace, path.dirname(source), file))) {
      findings.push(`${source}: a dead link to ${target}`);
    }
  }
}

assert.ok(
  existsSync(path.join(output, "index.html")),
  "Build the documentation first: pnpm build:docs",
);

const files = readdirSync(output, { recursive: true }).filter(
  (file) => file.endsWith(".html") && file !== "404.html",
);

const built = new Map(
  files.map((file) => {
    const { window } = new JSDOM(readFileSync(path.join(output, file), "utf8"));

    return [file, window];
  }),
);

const getFile = (route) => {
  if (route === "" || route.endsWith("/")) {
    return `${route}index.html`;
  }

  if (path.extname(route) === "") {
    return `${route}.html`;
  }

  return route;
};

for (const [file, { document }] of built) {
  if (document.querySelectorAll("h1").length !== 1) {
    findings.push(`${file}: not exactly one h1`);
  }

  const address = new URL(`${base}${file}`, "https://docs.local");

  for (const anchor of document.querySelectorAll("a[href]")) {
    const target = new URL(anchor.getAttribute("href"), address);

    if (target.origin !== address.origin) {
      continue;
    }

    if (!target.pathname.startsWith(base)) {
      findings.push(`${file}: a link leaves the site: ${target.pathname}`);
      continue;
    }

    const targetFile = getFile(
      decodeURIComponent(target.pathname.slice(base.length)),
    );

    if (!existsSync(path.join(output, targetFile))) {
      findings.push(`${file}: a dead link to ${targetFile}`);
      continue;
    }

    const id = decodeURIComponent(target.hash.slice(1));
    const window = built.get(targetFile);

    if (id !== "" && window?.document.getElementById(id) === null) {
      findings.push(`${file}: no ${targetFile}#${id}`);
    }
  }

  for (const image of document.querySelectorAll("img")) {
    if (!image.hasAttribute("alt")) {
      findings.push(`${file}: an image without alt text`);
    }
  }
}

if (findings.length > 0) {
  console.error(findings.join("\n"));
  process.exit(1);
}

console.log(
  `${links} relative links in ${sources.length} files and every anchor of ${files.length} built pages lead somewhere.`,
);

/**
 * Writes `data/site-pages.json`: the site's written pages as plain text, for the `search_site` and `read_page` reads of
 * the API and the AI chat. Runs with `npm run build` and `npm run dev`, so a refreshed guide is there after its own deploy.
 *
 * The sources are TypeScript modules of the Nuxt app. They are data without side effects, so they are transpiled and
 * evaluated here instead of teaching the API build to compile the app.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const ts = createRequire(import.meta.url)("typescript");
const loaded = new Map();

/** Evaluates a TypeScript or JSON module of the app and everything it imports by a relative path. */
export function loadModule(file) {
  const path = [file, `${file}.ts`, join(file, "index.ts")].find((one) => /\.(ts|json)$/.test(one) && existsSync(one));
  if (!path) throw new Error(`Module not found: ${file}`);
  if (loaded.has(path)) return loaded.get(path).exports;
  const module = { exports: {} };
  loaded.set(path, module);
  const source = readFileSync(path, "utf8");
  if (path.endsWith(".json")) return (module.exports = JSON.parse(source));
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const require = (name) => {
    if (!name.startsWith(".")) throw new Error(`${path} imports "${name}": only relative modules can be read here`);
    return loadModule(resolve(dirname(path), name));
  };
  vm.runInNewContext(`(function (module, exports, require) {${outputText}\n})`, { console })(module, module.exports, require);
  return module.exports;
}

const table = ({ columns, rows, note }) =>
  [columns.join(" | "), columns.map(() => "---").join(" | "), ...rows.map((row) => row.join(" | ")), note].filter(Boolean).join("\n");

const link = ({ label, to, href, note }) => `- [${label}](${to || href || ""})${note ? `: ${note}` : ""}`;

/** One content block as Markdown. An unknown type stops the build: its text would be missing without a word. */
export function blockText(block) {
  const titled = (text) => [block.title && `**${block.title}**`, text].filter(Boolean).join("\n");
  switch (block.type) {
    case "p":
      return block.text;
    case "tip":
    case "warn":
    case "info":
      return titled(block.text);
    case "list":
      return block.items.map((item, i) => `${block.ordered ? `${i + 1}.` : "-"} ${item}`).join("\n");
    case "steps":
      return block.steps.map((step, i) => `${i + 1}. **${step.h}** ${step.p}`).join("\n");
    case "table":
      return table(block.table);
    case "video":
      return `Video: ${block.video.title} (${block.video.channel}), https://www.youtube.com/watch?v=${block.video.id}`;
    case "links":
      return titled(block.links.map(link).join("\n"));
    case "kv":
      return block.kv.map(({ k, v }) => `- ${k}: ${v}`).join("\n");
    case "quote":
      return `> ${block.text}${block.cite ? ` (${block.cite})` : ""}`;
    default:
      throw new Error(`Unknown guide block "${block.type}": add it to scripts/build-site-pages.mjs`);
  }
}

export function guideText(guide) {
  return [
    guide.lede,
    guide.stats?.map((stat) => `- ${stat.num}: ${stat.label}`).join("\n"),
    ...guide.sections.map((section) => [`## ${section.title}`, ...section.blocks.map(blockText)].join("\n\n")),
    guide.faqs?.length && ["## Questions", ...guide.faqs.map((faq) => `**${faq.q}**\n${faq.a}`)].join("\n\n"),
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function sitePages() {
  const app = join(root, "app/app");
  const { GUIDES_INDEX } = loadModule(join(app, "data/guides/registry"));
  const { FAQS } = loadModule(join(app, "data/faq"));
  const { TOOLS } = loadModule(join(app, "data/tools"));
  const { RESEARCH } = loadModule(join(app, "data/toolResearch"));
  const { PAGE_SEO } = loadModule(join(app, "utils/seo"));

  const pages = [];
  for (const { slug, route } of GUIDES_INDEX) {
    // The hub also lists pages that are not guide articles (the FAQ, creators).
    const file = join(app, `data/guides/${slug}.ts`);
    if (!existsSync(file)) continue;
    const guide = loadModule(file).default;
    if (guide?.sections)
      pages.push({ path: route, kind: "guide", title: guide.title, updated: guide.updated ?? null, text: guideText(guide) });
  }
  pages.push({
    path: "/faq",
    kind: "faq",
    title: "Warframe FAQ",
    updated: null,
    text: FAQS.map((faq) => `**${faq.q}**\n${faq.a}`).join("\n\n"),
  });
  for (const tool of TOOLS) {
    const research = RESEARCH[tool.slug];
    if (!research?.overview) continue;
    const facts = [
      `${tool.name}: ${tool.url}`,
      `Category: ${tool.category}. Platforms: ${tool.platforms.join(", ")}.${tool.openSource ? " Open source." : ""}`,
    ];
    pages.push({
      path: `/tools/${tool.slug}`,
      kind: "tool",
      title: tool.name,
      updated: tool.enrichedAt?.slice(0, 10) ?? null,
      text: [...facts, research.overview].join("\n\n"),
    });
  }
  const written = new Set(pages.map((page) => page.path));
  for (const [path, seo] of Object.entries(PAGE_SEO)) {
    if (written.has(path) || path === "/account") continue;
    pages.push({ path, kind: "page", title: seo.title, updated: null, text: seo.description });
  }
  return pages;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const pages = sitePages();
  mkdirSync(join(root, "data"), { recursive: true });
  writeFileSync(join(root, "data/site-pages.json"), JSON.stringify(pages));
  console.log(
    `data/site-pages.json: ${pages.length} pages, ${Math.round(pages.reduce((sum, page) => sum + page.text.length, 0) / 1024)} KB`
  );
}

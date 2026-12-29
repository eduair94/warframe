import { readFileSync } from "fs";
import { join } from "path";
import { badRequest, notFound } from "./params";
import { words } from "./text";

/** One written page of the site, as `scripts/build-site-pages.mjs` leaves it. */
export interface SitePage {
  path: string;
  kind: "guide" | "faq" | "tool" | "page";
  title: string;
  updated: string | null;
  text: string;
}

/** A long guide comes in parts, cut between paragraphs. */
export const PART_CHARS = 9_000;

/** A page with its words, so a search does not read 400 KB of text again. */
interface Indexed {
  page: SitePage;
  title: string;
  body: string;
}
const spaced = (text: string) => ` ${words(text).join(" ")} `;

export class SitePages {
  private pages: SitePage[] | null = null;
  private index: Indexed[] | null = null;

  constructor(
    private readonly load: () => SitePage[] = () => JSON.parse(readFileSync(join(process.cwd(), "data", "site-pages.json"), "utf8"))
  ) {}

  private all(): SitePage[] {
    if (!this.pages) this.pages = this.load();
    return this.pages;
  }

  search(q: string, limit: number) {
    const wanted = words(q);
    if (!wanted.length) throw badRequest('"q" needs at least one word.');
    this.index ??= this.all().map((page) => ({ page, title: spaced(page.title), body: spaced(page.text) }));
    return this.index
      .map((one) => ({ page: one.page, score: this.score(one, wanted) }))
      .filter(({ score }) => score > 0)
      .sort((a, b) => b.score - a.score || a.page.path.localeCompare(b.page.path))
      .slice(0, limit)
      .map(({ page }) => ({
        title: page.title,
        kind: page.kind,
        path: page.path,
        updated: page.updated,
        excerpt: excerpt(page.text, wanted),
      }));
  }

  /** Every word counts once in the title (heavily) and by how often it is in the text, with less for each repeat. */
  private score({ title, body }: Indexed, wanted: string[]): number {
    let score = 0;
    let found = 0;
    for (const word of wanted) {
      const times = body.split(` ${word}`).length - 1;
      const inTitle = title.includes(` ${word}`);
      if (times || inTitle) found += 1;
      score += (inTitle ? 6 : 0) + Math.log2(1 + times);
    }
    // A page with all the words goes before a page that repeats one of them.
    return found ? score * (found / wanted.length) ** 2 : 0;
  }

  read(path: string, part: number) {
    const clean = `/${path
      .replace(/^https?:\/\/[^/]+/, "")
      .replace(/[?#].*$/, "")
      .replace(/^\/+|\/+$/g, "")}`;
    const page = this.all().find((one) => one.path === clean);
    if (!page) throw notFound(`There is no written page at "${clean}". Take the path from a page search.`);
    const parts = split(page.text);
    if (part > parts.length) throw badRequest(`That page has ${parts.length} part${parts.length > 1 ? "s" : ""}.`);
    return { title: page.title, kind: page.kind, path: page.path, updated: page.updated, part, parts: parts.length, text: parts[part - 1] };
  }
}

function excerpt(text: string, wanted: string[]): string {
  const paragraphs = text.split(/\n{2,}/);
  const best =
    paragraphs.find((one) => wanted.every((word) => words(one).some((w) => w.startsWith(word)))) ??
    paragraphs.find((one) => words(one).some((w) => w.startsWith(wanted[0]))) ??
    paragraphs[0];
  return best.length > 280 ? `${best.slice(0, 280).replace(/\s+\S*$/, "")}…` : best;
}

function split(text: string): string[] {
  const parts: string[] = [];
  let current = "";
  for (const paragraph of text.split(/\n{2,}/)) {
    if (current && current.length + paragraph.length > PART_CHARS) {
      parts.push(current);
      current = "";
    }
    current += `${current ? "\n\n" : ""}${paragraph}`;
  }
  return current || !parts.length ? [...parts, current] : parts;
}

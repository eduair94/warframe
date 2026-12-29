import { ApiError, notFound } from "./params";
import type { SiteReads } from "./siteReads";
import { matchScore, plain, words } from "./text";

/** One row of the site's `/market_analytics`. */
export interface MarketRow {
  url_name: string;
  item_name: string;
  tags: string[];
  vaulted: boolean | null;
  ducats: number;
  buy: number;
  sell: number;
  volume: number;
  avg_price: number;
  spread: number;
  spreadPct: number;
  discountPct: number;
  dataDays: number;
  change24h: number | null;
  change7d: number | null;
  change30d: number | null;
  volatility: number | null;
  trend: string;
  atl: number | null;
  ath: number | null;
  pctFromAtl: number | null;
}

export const round = (value: unknown, digits = 1): number | null => {
  const number = Number(value);
  if (value === null || value === undefined || !Number.isFinite(number)) return null;
  return Math.round(number * 10 ** digits) / 10 ** digits;
};
/** The site stores 0 when nobody sells or buys. A price of 0 would read as "free". */
export const price = (value: unknown): number | null => (Number(value) > 0 ? round(value) : null);

/** The page of the site about an item. Only sets and relics have one; the rest open the home table filtered. */
export function itemPath(row: { url_name: string; item_name: string }): string {
  if (/_set$/.test(row.url_name)) return `/set/${row.url_name}`;
  if (/_relic$/.test(row.url_name)) return `/relic/${row.url_name}`;
  return `/?q=${encodeURIComponent(row.item_name)}`;
}

export const itemRef = (row: { url_name: string; item_name: string }) => ({ name: row.item_name, slug: row.url_name, page: itemPath(row) });

export function itemRow(row: MarketRow) {
  return {
    ...itemRef(row),
    price: price(row.sell),
    buyOffer: price(row.buy),
    average48h: price(row.avg_price),
    volume48h: row.volume || 0,
    changePct: { day: round(row.change24h), week: round(row.change7d), month: round(row.change30d) },
    ...(row.ducats ? { ducats: row.ducats } : {}),
    ...(row.vaulted === null || row.vaulted === undefined ? {} : { vaulted: row.vaulted }),
    tags: row.tags,
  };
}

export async function marketRows(reads: SiteReads): Promise<{ rows: MarketRow[]; updatedAt: string }> {
  const data = await reads.get("/market_analytics");
  return { rows: data.items ?? [], updatedAt: data.meta?.generatedAt };
}

/** The best matches for a typed name, best first. A set goes before its parts, and what trades more before what does not. */
export function findRows<T extends { item_name: string; url_name: string; volume?: number }>(
  rows: T[],
  text: string,
  localized?: Record<string, string>
): T[] {
  const wanted = words(text.replace(/_/g, " "));
  return rows
    .map((row) => ({
      row,
      score: Math.max(matchScore(row.item_name, wanted), localized?.[row.url_name] ? matchScore(localized[row.url_name], wanted) : 0),
    }))
    .filter(({ score }) => score > 0)
    .sort(
      (a, b) =>
        b.score + (/_set$/.test(b.row.url_name) ? 5 : 0) - a.score - (/_set$/.test(a.row.url_name) ? 5 : 0) ||
        (b.row.volume || 0) - (a.row.volume || 0)
    )
    .map(({ row }) => row);
}

/**
 * The record a caller means by a slug or a name. "ash prime" is not an item, "Ash Prime Set" is: the set is what people
 * mean. Anything less certain is an error with the candidates, never a guess about another item's price.
 */
export function resolveRow<T extends { item_name: string; url_name: string }>(rows: T[], ref: string, what = "item"): T {
  const slug = ref
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  const exact = rows.find((row) => row.url_name === slug) ?? rows.find((row) => plain(row.item_name) === plain(ref));
  if (exact) return exact;
  const suffixed = rows.find((row) => row.url_name === `${slug}_set`) ?? rows.find((row) => row.url_name === `${slug}_relic`);
  if (suffixed) return suffixed;
  const near = findRows(rows, ref).slice(0, 5);
  throw notFound(
    `There is no ${what} "${ref.slice(0, 80)}".${near.length ? ` Did you mean: ${near.map((row) => `${row.item_name} (${row.url_name})`).join(", ")}?` : " Search for it first."}`
  );
}

export interface Paged {
  limit: number;
  offset: number;
}

export function paged<T, R>(rows: T[], { limit, offset }: Paged, shape: (row: T) => R) {
  const items = rows.slice(offset, offset + limit).map(shape);
  return { total: rows.length, count: items.length, offset, items };
}

/** Sorts by a number and leaves the rows that lack it at the end, whatever the direction. */
export function sortBy<T>(rows: T[], value: (row: T) => number | null | undefined, order: "asc" | "desc" = "desc"): T[] {
  const sign = order === "asc" ? 1 : -1;
  const of = (row: T) => {
    const one = value(row);
    return one === null || one === undefined || !Number.isFinite(one) ? null : one;
  };
  return rows
    .map((row) => ({ row, key: of(row) }))
    .sort((a, b) => (a.key === null || b.key === null ? Number(a.key === null) - Number(b.key === null) : sign * (a.key - b.key)))
    .map(({ row }) => row);
}

export function quantile(sorted: number[], q: number): number | null {
  if (!sorted.length) return null;
  const at = (sorted.length - 1) * q;
  const low = Math.floor(at);
  return round(sorted[low] + (sorted[Math.min(low + 1, sorted.length - 1)] - sorted[low]) * (at - low));
}

export { ApiError };

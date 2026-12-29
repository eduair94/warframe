import { ENDO_REVIEW, flipRow } from "./endoFlips";
import { ApiError, badRequest, notFound, type Input, type Params } from "./params";
import { chanceOf, relicValue, REFINEMENTS, rarityOf, type Refinement, type Reward } from "./relicValue";
import {
  findRows,
  itemPath,
  itemRef,
  itemRow,
  marketRows,
  type MarketRow,
  paged,
  price,
  quantile,
  resolveRow,
  round,
  sortBy,
} from "./market";
import type { SitePages } from "./sitePages";
import type { SiteReads } from "./siteReads";
import type { AccountReads } from "../account/AccountStore";
import { matchScore, plain, words } from "./text";

/**
 * Every read the public API offers, written once. The REST routes, the OpenAPI document and the MCP tools (which the AI
 * chat of the site also uses) are built from this list, so they cannot say different things.
 *
 * What leaves here is what this site computes: averages, values, changes, statistics. Player names, player ids and
 * single orders of other people never do. Every record has `page`, the path of the page that shows it.
 */

/** `public`: anybody. `key`: a free account. `account`: reads the caller's own data. `write`: changes it. */
export type Access = "public" | "key" | "account" | "write";

export interface ReadContext {
  reads: SiteReads;
  pages: SitePages;
  /** The caller's own data. Only for `account` and `write`. */
  account?: AccountReads;
}

export interface Read {
  /** The MCP tool. */
  name: string;
  title: string;
  description: string;
  method: "GET" | "PUT" | "DELETE";
  /** The REST path below `/v1`, with `{name}` for the arguments marked `path`. */
  path: string;
  access: Access;
  /** Part of the short list for a model with little context. */
  core?: true;
  params: Params;
  run(ctx: ReadContext, input: Input): Promise<unknown>;
}

const LANGUAGES = ["en", "es", "pt", "de", "fr", "ru", "ko", "ja", "zh-hans", "zh-hant", "pl", "it", "uk"] as const;
const TIERS = ["lith", "meso", "neo", "axi", "requiem"] as const;

const slugParam = (what: string, example: string) =>
  ({
    slug: { type: "string", path: true, required: true, description: `${what}: its slug, or its exact English name.`, example },
  }) as const;
const page = {
  limit: { type: "integer", minimum: 1, maximum: 100, default: 20, description: "How many records, up to 100." },
  offset: { type: "integer", minimum: 0, maximum: 5000, default: 0, description: "How many records to skip." },
} as const;
const order = { type: "string", enum: ["desc", "asc"], default: "desc", description: "desc: the highest first." } as const;

const UNITS = "Prices are platinum.";

const LIST_SORTS: Record<string, (row: MarketRow) => number | null> = {
  volume: (row) => row.volume,
  price: (row) => price(row.sell),
  change_day: (row) => row.change24h,
  change_week: (row) => row.change7d,
  change_month: (row) => row.change30d,
  volatility: (row) => row.volatility,
  above_lowest: (row) => row.pctFromAtl,
  spread: (row) => (row.buy > 0 && row.sell > 0 ? row.spreadPct : null),
};

const ducatRate = (row: MarketRow): number | null => (row.ducats > 0 && row.sell > 0 ? row.ducats / row.sell : null);

function movers(rows: MarketRow[], period: "day" | "week" | "month", direction: "up" | "down", minVolume: number): MarketRow[] {
  const change = LIST_SORTS[`change_${period}`];
  const moved = rows.filter((row) => row.volume >= minVolume && (direction === "up" ? (change(row) ?? 0) > 0 : (change(row) ?? 0) < 0));
  return sortBy(moved, change, direction === "up" ? "desc" : "asc");
}

interface RelicRow {
  relicName: string;
  url_name: string;
  tier: string;
  vaulted: boolean;
  resurgence: boolean;
  relic: { buy: number; sell: number; volume: number; avgPrice: number };
  rewards: Reward[];
}
const relicSource = (row: RelicRow) => (row.vaulted ? "vaulted" : row.resurgence ? "prime_resurgence" : "farmable");
const relicName = (row: RelicRow) => ({ ...row, item_name: `${row.relicName} Relic` });

function relicSummary(row: RelicRow, refinement: Refinement) {
  const best = [...row.rewards].sort((a, b) => b.price - a.price)[0];
  return {
    ...itemRef(relicName(row)),
    tier: row.tier,
    source: relicSource(row),
    expectedValue: round(relicValue(row.rewards, refinement), 2),
    refinement,
    relicPrice: price(row.relic?.sell),
    ...(best?.price > 0 ? { bestDrop: { name: best.item_name, price: price(best.price), chancePct: chanceOf(best, refinement) } } : {}),
  };
}

const setRow = (row: any) => ({
  ...itemRef(row),
  setPrice: price(row.set?.sell),
  partsPrice: row.missingParts ? null : price(row.byParts?.sell),
  /** Platinum saved by buying the parts one by one. Negative: the set is cheaper. */
  savedByParts: row.missingParts ? null : round(row.acquire?.save),
  volume48h: row.set?.volume || 0,
  parts: row.partsCount,
});

const missionPath = (slug: string) => `/mission/${slug}`;
const missionRow = (row: any) => ({
  name: `${row.location} (${row.planet})`,
  slug: row.slug,
  page: missionPath(row.slug),
  planet: row.planet,
  mission: row.missionType || row.gameMode,
  ...(row.faction ? { faction: row.faction } : {}),
  ...(row.minLevel ? { levels: [row.minLevel, row.maxLevel] } : {}),
  platinumPerRun: round(row.bestValue),
});

const rivenPath = (slug: string) => `/riven-value?weapon=${slug}`;
const rivenRow = (row: any) => ({
  name: `${row.item_name} Riven`,
  slug: row.url_name,
  page: rivenPath(row.url_name),
  weaponClass: row.group,
  rivenType: row.riven_type,
  disposition: row.disposition,
  listed: row.auctionCount,
  cheapest: price(row.minBuyout),
});

/** What asking prices look like, over the auctions the site has stored. No seller, no single auction. */
export function rivenStats(items: any[]) {
  const asks = items.filter((one) => one.visible !== false && !one.closed && Number(one.buyout_price) > 0);
  const prices = asks.map((one) => Number(one.buyout_price)).sort((a, b) => a - b);
  const byStat = new Map<string, number[]>();
  for (const one of asks) {
    for (const stat of one.item?.attributes ?? []) {
      if (!stat.positive || !stat.url_name) continue;
      byStat.set(stat.url_name, [...(byStat.get(stat.url_name) ?? []), Number(one.buyout_price)]);
    }
  }
  const stats = [...byStat]
    .filter(([, list]) => list.length >= 5)
    .map(([name, list]) => ({
      stat: name.replace(/_\/_/g, " / ").replace(/_/g, " "),
      listed: list.length,
      medianAsk: quantile(
        list.sort((a, b) => a - b),
        0.5
      ),
    }))
    .sort((a, b) => (b.medianAsk ?? 0) - (a.medianAsk ?? 0));
  return {
    listed: prices.length,
    askPrice: {
      lowest: prices[0] ?? null,
      quarter: quantile(prices, 0.25),
      median: quantile(prices, 0.5),
      threeQuarters: quantile(prices, 0.75),
      highest: prices[prices.length - 1] ?? null,
    },
    medianAskByPositiveStat: stats.slice(0, 15),
  };
}

const days = (points: any[], count: number) =>
  points
    .slice(-count)
    .map((point) => ({
      date: point.date,
      average: round(point.avg_price),
      lowestAsk: price(point.sell),
      highestBid: price(point.buy),
      volume: point.volume ?? 0,
    }));

const ladder = (levels: any[] = []) => levels.slice(0, 15).map(({ price: at, quantity, orders }) => ({ price: at, quantity, orders }));

async function item(ctx: ReadContext, ref: string) {
  const { rows, updatedAt } = await marketRows(ctx.reads);
  return { row: resolveRow(rows, ref), updatedAt };
}

export const REGISTRY: Read[] = [
  {
    name: "search",
    title: "Search items, missions and riven weapons",
    description: `Start here when you have a name. Finds items (sets, parts, relics, mods, arcanes, weapons), riven weapons and missions, with the current price of each item. ${UNITS} Use lang when the name is not in English.`,
    method: "GET",
    path: "/search",
    access: "public",
    core: true,
    params: {
      q: { type: "string", required: true, description: 'A name or the start of its words, e.g. "ash prime sys".', example: "ash prime" },
      lang: { type: "string", enum: LANGUAGES, default: "en", description: "Language of the name. Answers always carry the English name." },
      limit: { ...page.limit, maximum: 25, default: 8 },
    },
    async run({ reads }, { q, lang, limit }) {
      const [{ rows }, weapons, missions, names] = await Promise.all([
        marketRows(reads),
        reads.get("/riven_weapons"),
        reads.get("/missions"),
        lang === "en"
          ? undefined
          : reads
              .get(`/i18n/items/${lang}`)
              .then((data) => data.map)
              .catch(() => undefined),
      ]);
      const wanted = words(q);
      const items = findRows(rows, q, names);
      const best = <T>(list: T[], name: (one: T) => string) =>
        list
          .map((one) => ({ one, score: matchScore(name(one), wanted) }))
          .filter(({ score }) => score > 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, 5)
          .map(({ one }) => one);
      return {
        total: items.length,
        items: items
          .slice(0, limit)
          .map((row) => ({ ...itemRow(row), ...(names?.[row.url_name] ? { localName: names[row.url_name] } : {}) })),
        rivenWeapons: best(weapons.weapons as any[], (one) => one.item_name).map(rivenRow),
        missions: best(missions.rows as any[], (one) => `${one.location} ${one.planet}`).map(missionRow),
      };
    },
  },
  {
    name: "get_item",
    title: "Price of an item",
    description: `Price now, highest buy offer, 48-hour average and volume, change over a day, a week and a month, and the lowest and highest average seen by this site, for one item. ${UNITS} A low volume48h (under 5) means that the price is only an ask: say so.`,
    method: "GET",
    path: "/items/{slug}",
    access: "public",
    core: true,
    params: slugParam("The item", "ash_prime_set"),
    async run(ctx, { slug }) {
      const { row, updatedAt } = await item(ctx, slug);
      const book = await ctx.reads.get(`/orders/${encodeURIComponent(row.url_name)}`).catch(() => null);
      return {
        ...itemRow(row),
        trend: row.trend,
        volatilityPct: round(row.volatility),
        history: {
          days: row.dataDays,
          lowestAverage: price(row.atl),
          highestAverage: price(row.ath),
          aboveLowestPct: round(row.pctFromAtl),
        },
        updatedAt: book?.updatedAt ?? updatedAt,
      };
    },
  },
  {
    name: "get_item_history",
    title: "Price history of an item",
    description: `One point per day for one item: average price, lowest ask, highest bid and volume. Use it for "did it go up", "is it a good moment to sell". ${UNITS}`,
    method: "GET",
    path: "/items/{slug}/history",
    access: "key",
    core: true,
    params: {
      ...slugParam("The item", "ash_prime_set"),
      days: { type: "integer", minimum: 2, maximum: 365, default: 30, description: "How many of the last days." },
    },
    async run(ctx, { slug, days: count }) {
      const { row } = await item(ctx, slug);
      const data = await ctx.reads.get(`/price_history/${encodeURIComponent(row.url_name)}`);
      return {
        ...itemRef(row),
        trend: data.trend ? { direction: data.trend.direction, changePct: round(data.trend.changePercent) } : null,
        points: days(data.points ?? [], count),
      };
    },
  },
  {
    name: "get_item_depth",
    title: "Supply and demand of an item",
    description: `How many units are offered and wanted at each price, added up, and for mods and arcanes the price per rank. Use it for "how fast would it sell" and "what does it cost at max rank". ${UNITS}`,
    method: "GET",
    path: "/items/{slug}/depth",
    access: "key",
    params: slugParam("The item", "blind_rage"),
    async run(ctx, { slug }) {
      const { row } = await item(ctx, slug);
      const book = await ctx.reads.get(`/orders/${encodeURIComponent(row.url_name)}`);
      const ranks = Array.isArray(book.rankPrices) ? book.rankPrices : Array.isArray(book.rankPrices?.ranks) ? book.rankPrices.ranks : [];
      return {
        ...itemRef(row),
        offered: ladder(book.sell),
        wanted: ladder(book.buy),
        ...(ranks.length
          ? {
              byRank: ranks.map((one: any) => ({
                rank: one.rank,
                lowestAsk: price(one.ask ?? one.sell),
                highestBid: price(one.bid ?? one.buy),
              })),
            }
          : {}),
        updatedAt: book.updatedAt,
      };
    },
  },
  {
    name: "get_item_drops",
    title: "Where an item drops",
    description:
      "Missions and relics that drop one item, with the chance in percent. An empty list means that no mission or relic drops it now: it can still come from a quest, a shop or crafting.",
    method: "GET",
    path: "/items/{slug}/drops",
    access: "key",
    core: true,
    params: slugParam("The item", "condition_overload"),
    async run(ctx, { slug }) {
      const { row } = await item(ctx, slug);
      const data = await ctx.reads.get(`/drops/item/${encodeURIComponent(row.item_name)}`);
      return {
        ...itemRef(row),
        missions: (data.missions ?? [])
          .slice(0, 40)
          .map((one: any) => ({
            name: `${one.location} (${one.planet})`,
            page: missionPath(one.slug),
            mission: one.gameMode,
            rotation: one.rotation,
            chancePct: one.chance,
          })),
        relics: (data.relics ?? []).slice(0, 40).map((one: any) => ({
          name: `${one.relicName} Relic`,
          page: `/relic/${plain(one.relicName).replace(/ /g, "_")}_relic`,
          rarity: rarityOf(one),
          chancePct: one.chance,
          /** Empty for a relic that no mission drops today. */
          farmedAt: (one.farmNodes ?? [])
            .slice(0, 5)
            .map((node: any) => ({
              name: `${node.location} (${node.planet})`,
              rotation: node.rotation ?? null,
              chancePct: node.chance ?? null,
            })),
        })),
      };
    },
  },
  {
    name: "list_items",
    title: "Filter and rank the whole market",
    description: `The full market with filters and an order: by price, volume, change, volatility or distance to the lowest price ever seen. Use minVolume 10 or more when somebody will trade on the answer. ${UNITS} above_lowest with order asc = nearest to their historic low.`,
    method: "GET",
    path: "/items",
    access: "key",
    core: true,
    params: {
      q: { type: "string", description: "Words of the name." },
      tag: {
        type: "string",
        description:
          "One tag: mod, relic, set, prime, warframe, weapon, blueprint, arcane_enhancement, rare, legendary, melee, primary, secondary, syndicate…",
        example: "arcane_enhancement",
      },
      minPrice: { type: "number", minimum: 0, description: "Lowest price in platinum." },
      maxPrice: { type: "number", minimum: 0, description: "Highest price in platinum." },
      minVolume: { type: "integer", minimum: 0, default: 0, description: "Fewest units traded in 48 hours." },
      vaulted: { type: "boolean", description: "true: only vaulted Prime items. false: only the ones still available." },
      sort: { type: "string", enum: Object.keys(LIST_SORTS), default: "volume", description: "What to order by." },
      order,
      ...page,
    },
    async run({ reads }, input) {
      const { rows, updatedAt } = await marketRows(reads);
      const wanted = words(input.q ?? "");
      const kept = rows.filter(
        (row) =>
          (!wanted.length || matchScore(row.item_name, wanted) > 0) &&
          (!input.tag || row.tags.includes(input.tag.toLowerCase())) &&
          (input.minPrice === undefined || row.sell >= input.minPrice) &&
          (input.maxPrice === undefined || (row.sell > 0 && row.sell <= input.maxPrice)) &&
          row.volume >= input.minVolume &&
          (input.vaulted === undefined || row.vaulted === input.vaulted)
      );
      return { ...paged(sortBy(kept, LIST_SORTS[input.sort], input.order), input as any, itemRow), updatedAt };
    },
  },
  {
    name: "get_highlights",
    title: "Today's highlights",
    description: `The short answer to "what is interesting today": what rose and fell most in a week, the relics worth most to open, the best ducats per platinum and the sets that are cheapest to build from parts. Five of each, only with real trading volume. ${UNITS}`,
    method: "GET",
    path: "/highlights",
    access: "public",
    core: true,
    params: {},
    async run({ reads }) {
      const [{ rows, updatedAt }, relics, sets] = await Promise.all([
        marketRows(reads),
        reads.get("/relics_ev"),
        reads.get("/sets_comparison"),
      ]);
      const short = (row: MarketRow) => ({ ...itemRef(row), price: price(row.sell), volume48h: row.volume, weekPct: round(row.change7d) });
      const farmable = (relics.relics as RelicRow[]).filter((row) => relicSource(row) === "farmable");
      return {
        rising: movers(rows, "week", "up", 20).slice(0, 5).map(short),
        falling: movers(rows, "week", "down", 20).slice(0, 5).map(short),
        relicsToOpen: sortBy(farmable, (row) => relicValue(row.rewards, "radiant"))
          .slice(0, 5)
          .map((row) => relicSummary(row, "radiant")),
        ducats: sortBy(
          rows.filter((row) => row.volume >= 10),
          ducatRate
        )
          .slice(0, 5)
          .map((row) => ({ ...itemRef(row), price: price(row.sell), ducats: row.ducats, ducatsPerPlatinum: round(ducatRate(row)) })),
        setsFromParts: sortBy(
          (sets.sets as any[]).filter((row) => !row.missingParts && row.set?.volume >= 10),
          (row) => row.acquire?.save
        )
          .slice(0, 5)
          .map(setRow),
        updatedAt,
      };
    },
  },
  {
    name: "list_movers",
    title: "What went up or down",
    description: `Items whose average price rose or fell most over a day, a week or a month. ${UNITS} Changes are percent.`,
    method: "GET",
    path: "/movers",
    access: "key",
    params: {
      direction: { type: "string", enum: ["up", "down"], default: "up", description: "up: risers. down: fallers." },
      period: { type: "string", enum: ["day", "week", "month"], default: "week", description: "Over how long." },
      minVolume: {
        type: "integer",
        minimum: 0,
        default: 10,
        description: "Fewest units traded in 48 hours. Below 10 one sale moves the price.",
      },
      ...page,
    },
    async run({ reads }, input) {
      const { rows, updatedAt } = await marketRows(reads);
      return { ...paged(movers(rows, input.period, input.direction, input.minVolume), input as any, itemRow), updatedAt };
    },
  },
  {
    name: "list_sets",
    title: "Sets: whole or by parts",
    description: `Sets with the price of the whole set and of its parts bought one by one. savedByParts is the platinum you save with the parts; negative means that the set is cheaper. ${UNITS}`,
    method: "GET",
    path: "/sets",
    access: "key",
    core: true,
    params: {
      q: { type: "string", description: "Words of the name." },
      sort: { type: "string", enum: ["savedByParts", "setPrice", "volume48h"], default: "savedByParts", description: "What to order by." },
      order,
      minVolume: {
        type: "integer",
        minimum: 0,
        default: 5,
        description: "Fewest sets traded in 48 hours. 0 brings sets that nobody trades, whose price is only an ask.",
      },
      ...page,
    },
    async run({ reads }, input) {
      const { sets } = await reads.get("/sets_comparison");
      const wanted = words(input.q ?? "");
      const rows = (sets as any[])
        .map(setRow)
        .filter((row) => (!wanted.length || matchScore(row.name, wanted) > 0) && row.volume48h >= input.minVolume);
      return paged(
        sortBy(rows, (row) => row[input.sort as "setPrice"], input.order),
        input as any,
        (row) => row
      );
    },
  },
  {
    name: "get_set",
    title: "A Prime set and its parts",
    description: `The price of a set and of each part, with quantity, ducats and volume. ${UNITS}`,
    method: "GET",
    path: "/sets/{slug}",
    access: "key",
    params: slugParam("The set", "ash_prime_set"),
    async run(ctx, { slug }) {
      const { rows } = await marketRows(ctx.reads);
      const row = resolveRow(
        rows.filter((one) => /_set$/.test(one.url_name)),
        slug,
        "set"
      );
      const data = await ctx.reads.get(`/set_full/${encodeURIComponent(row.url_name)}`);
      const part = (one: any) => ({
        ...itemRef(one),
        quantity: one.quantity_for_set ?? 1,
        price: price(one.market?.sell),
        buyOffer: price(one.market?.buy),
        average48h: price(one.market?.avg_price),
        volume48h: one.market?.volume || 0,
        ducats: one.ducats || null,
      });
      const parts = (data.parts ?? []).map(part);
      const priced = parts.every((one: any) => one.price !== null);
      return {
        ...itemRow(row),
        parts,
        partsPrice: priced ? round(parts.reduce((sum: number, one: any) => sum + one.price * one.quantity, 0)) : null,
        updatedAt: data.meta?.newestPriceUpdate,
      };
    },
  },
  {
    name: "list_relics",
    title: "Relics by expected value",
    description: `Relics ordered by expectedValue: the platinum one opened relic gives on average, with each drop discounted by how often it is traded. ${UNITS} source: farmable (drops in missions today), prime_resurgence (bought with Aya) or vaulted.`,
    method: "GET",
    path: "/relics",
    access: "key",
    core: true,
    params: {
      tier: { type: "string", enum: TIERS, description: "Relic era." },
      source: { type: "string", enum: ["farmable", "prime_resurgence", "vaulted"], description: "Where it comes from today." },
      refinement: { type: "string", enum: REFINEMENTS, default: "intact", description: "radiant costs 100 Void Traces." },
      contains: { type: "string", description: 'Only relics that drop this item, e.g. "Forma Blueprint".' },
      sort: { type: "string", enum: ["expectedValue", "relicPrice"], default: "expectedValue", description: "What to order by." },
      order,
      ...page,
    },
    async run({ reads }, input) {
      const { relics } = await reads.get("/relics_ev");
      const wanted = words(input.contains ?? "");
      const rows = (relics as RelicRow[])
        .filter(
          (row) =>
            (!input.tier || row.tier.toLowerCase() === input.tier) &&
            (!input.source || relicSource(row) === input.source) &&
            (!wanted.length || row.rewards.some((one) => matchScore(one.item_name, wanted) > 0))
        )
        .map((row) => relicSummary(row, input.refinement));
      return paged(
        sortBy(rows, (row) => row[input.sort as "expectedValue"], input.order),
        input as any,
        (row) => row
      );
    },
  },
  {
    name: "get_relic",
    title: "What a relic holds and what it is worth",
    description: `The drops of a relic with their chance and price, the value of opening it intact or radiant, and its price unopened. Compare expectedValue with relicPrice to answer "open or sell". ${UNITS}`,
    method: "GET",
    path: "/relics/{slug}",
    access: "key",
    core: true,
    params: slugParam("The relic", "axi_a1_relic"),
    async run(ctx, { slug }) {
      const { relics } = await ctx.reads.get("/relics_ev");
      const row = resolveRow((relics as RelicRow[]).map(relicName), slug, "relic");
      return {
        ...itemRef(row),
        tier: row.tier,
        source: relicSource(row),
        expectedValue: { intact: round(relicValue(row.rewards, "intact"), 2), radiant: round(relicValue(row.rewards, "radiant"), 2) },
        relicPrice: price(row.relic?.sell),
        relicBuyOffer: price(row.relic?.buy),
        drops: row.rewards.map((one) => ({
          name: one.item_name,
          ...(one.url_name ? { page: itemPath({ url_name: one.url_name, item_name: one.item_name }) } : {}),
          rarity: rarityOf(one),
          chancePct: { intact: chanceOf(one, "intact"), radiant: chanceOf(one, "radiant") },
          price: price(one.price),
          volume48h: one.volume || 0,
          vaulted: one.vaulted === true,
        })),
      };
    },
  },
  {
    name: "list_ducats",
    title: "Prime parts to trade for ducats",
    description: "Prime parts by ducats per platinum: what to buy before Baro Ki'Teer comes. The price is the lowest ask in platinum.",
    method: "GET",
    path: "/ducats",
    access: "key",
    params: {
      maxPrice: { type: "number", minimum: 0, description: "Highest price of a part in platinum." },
      minVolume: { type: "integer", minimum: 0, default: 0, description: "Fewest units traded in 48 hours." },
      ...page,
    },
    async run({ reads }, input) {
      const { rows, updatedAt } = await marketRows(reads);
      const kept = rows.filter(
        (row) =>
          ducatRate(row) !== null &&
          !/_set$/.test(row.url_name) &&
          row.volume >= input.minVolume &&
          (input.maxPrice === undefined || row.sell <= input.maxPrice)
      );
      return {
        ...paged(sortBy(kept, ducatRate), input as any, (row) => ({
          ...itemRef(row),
          price: price(row.sell),
          ducats: row.ducats,
          ducatsPerPlatinum: round(ducatRate(row)),
          volume48h: row.volume,
        })),
        updatedAt,
      };
    },
  },
  {
    name: "list_endo_flips",
    title: "Mods to rank up and sell",
    description: `Mods that gain platinum when you buy them unranked, spend Endo and sell them at max rank, by platinum per 1,000 Endo. ${ENDO_REVIEW}`,
    method: "GET",
    path: "/endo-flips",
    access: "key",
    params: {
      maxEndo: { type: "integer", minimum: 0, description: "Most Endo to spend on one mod." },
      minVolume: { type: "integer", minimum: 0, default: 5, description: "Fewest maxed copies traded in 48 hours." },
      ...page,
    },
    async run({ reads }, input) {
      const { mods } = await reads.get("/endo_flip");
      const rows = (mods as any[])
        .map(flipRow)
        .filter(
          (row): row is NonNullable<typeof row> =>
            !!row && row.maxedVolume48h >= input.minVolume && (input.maxEndo === undefined || row.endo <= input.maxEndo)
        );
      return paged(
        sortBy(rows, (row) => row.platinumPer1000Endo),
        input as any,
        (row) => row
      );
    },
  },
  {
    name: "list_riven_weapons",
    title: "Weapons with rivens",
    description: `Weapons with their disposition, how many rivens this site has seen listed and the cheapest ask. ${UNITS}`,
    method: "GET",
    path: "/rivens",
    access: "key",
    params: {
      q: { type: "string", description: "Words of the weapon name." },
      sort: { type: "string", enum: ["listed", "cheapest", "disposition"], default: "listed", description: "What to order by." },
      order,
      ...page,
    },
    async run({ reads }, input) {
      const { weapons } = await reads.get("/riven_weapons");
      const wanted = words(input.q ?? "");
      const rows = (weapons as any[]).map(rivenRow).filter((row) => !wanted.length || matchScore(row.name, wanted) > 0);
      return paged(
        sortBy(rows, (row) => row[input.sort as "listed"], input.order),
        input as any,
        (row) => row
      );
    },
  },
  {
    name: "get_riven_stats",
    title: "What rivens of a weapon cost",
    description: `The spread of asking prices for rivens of one weapon and the median ask for each positive stat. ${UNITS} These are asks, not sales: a riven sells near the lower half. The sample is up to 100 listings.`,
    method: "GET",
    path: "/rivens/{slug}",
    access: "key",
    core: true,
    params: slugParam("The weapon", "rubico"),
    async run(ctx, { slug }) {
      const { weapons } = await ctx.reads.get("/riven_weapons");
      const row = resolveRow(weapons as any[], slug.replace(/[\s_]riven$/i, ""), "riven weapon");
      const data = await ctx.reads.get(`/riven_value/${encodeURIComponent(row.url_name)}`);
      const { listed: _listed, cheapest: _cheapest, ...weapon } = rivenRow(row);
      return { ...weapon, ...rivenStats(data.items ?? []) };
    },
  },
  {
    name: "list_missions",
    title: "Missions by platinum per run",
    description:
      "Missions ordered by platinumPerRun: the drops of the best rotation times their price. It counts tradeable drops only, not credits, Endo or time.",
    method: "GET",
    path: "/missions",
    access: "key",
    params: { q: { type: "string", description: "Words of the node, planet or mission type." }, ...page },
    async run({ reads }, input) {
      const { rows } = await reads.get("/missions");
      const wanted = words(input.q ?? "");
      const kept = (rows as any[]).filter(
        (row) => !wanted.length || matchScore(`${row.location} ${row.planet} ${row.missionType ?? ""} ${row.gameMode}`, wanted) > 0
      );
      return paged(
        sortBy(kept, (row) => row.bestValue),
        input as any,
        missionRow
      );
    },
  },
  {
    name: "get_mission",
    title: "Rewards of a mission",
    description:
      "Every reward of a mission by rotation, with its chance in percent and its price in platinum. Take the slug from search or list_missions.",
    method: "GET",
    path: "/missions/{slug}",
    access: "key",
    params: { slug: { type: "string", path: true, required: true, description: "The mission slug.", example: "saturn-cephalon-capture" } },
    async run({ reads }, { slug }) {
      const { rows } = await reads.get("/missions");
      const row = (rows as any[]).find((one) => one.slug === slug.toLowerCase());
      if (!row) throw notFound(`There is no mission "${slug.slice(0, 80)}". Search for it first.`);
      const data = await reads.get(`/mission/${encodeURIComponent(row.slug)}`);
      return {
        ...missionRow(row),
        rotations: (data.rotations ?? []).map((one: any) => ({
          rotation: one.rotation,
          platinumPerRun: round(one.value),
          rewards: (one.rewards ?? []).map((reward: any) => ({
            name: reward.itemName,
            chancePct: reward.chance,
            price: price(reward.price),
          })),
        })),
      };
    },
  },
  {
    name: "get_foundry_item",
    title: "How to craft a weapon or Warframe",
    description: "Mastery rank needed, mastery points and the components and resources to craft one Warframe, weapon or companion.",
    method: "GET",
    path: "/foundry/{slug}",
    access: "key",
    params: slugParam("The item", "Acceltra"),
    async run({ reads }, { slug }) {
      const { items } = await reads.get("/foundry/catalogue");
      const rows = (items as any[]).map((one) => ({ ...one, item_name: one.name, url_name: plain(one.name).replace(/ /g, "_") }));
      const row = resolveRow(rows, slug, "craftable item");
      // Components come with the game's internal name ("ConcentratedGas").
      const label = (name: string) => name.replace(/([a-z])([A-Z])/g, "$1 $2");
      return {
        name: row.name,
        slug: row.url_name,
        page: "/foundry",
        category: row.category,
        masteryRank: row.masteryReq ?? 0,
        masteryPoints: row.masteryPoints,
        wiki: row.wikiaUrl,
        needs: (row.components ?? []).map((one: any) => ({
          name: label(one.name),
          quantity: one.itemCount,
          kind: one.resource ? "resource" : "component",
        })),
      };
    },
  },
  {
    name: "search_site",
    title: "Search the guides",
    description:
      "Searches what this site has written: farming and progression guides, the FAQ, community tools and the site's own pages. In English. Use it for how-to questions, then read the page.",
    method: "GET",
    path: "/pages",
    access: "key",
    core: true,
    params: {
      q: { type: "string", required: true, description: "English words.", example: "steel path endo" },
      limit: { ...page.limit, maximum: 20, default: 6 },
    },
    run: async ({ pages }, { q, limit }) => ({ items: pages.search(q, limit).map(({ path, ...rest }) => ({ ...rest, page: path })) }),
  },
  {
    name: "read_page",
    title: "Read a guide",
    description: "The text of one written page. Take the path from search_site. A long page comes in parts.",
    method: "GET",
    path: "/pages/read",
    access: "key",
    core: true,
    params: {
      path: { type: "string", required: true, description: "The path of the page.", example: "/guides/forma" },
      part: { type: "integer", minimum: 1, default: 1, description: "Which part, from 1." },
    },
    async run({ pages }, { path, part }) {
      const { path: at, ...rest } = pages.read(path, part);
      return { ...rest, page: at };
    },
  },
  {
    name: "market_status",
    title: "How fresh the data is",
    description: "When prices were last updated and whether the price sync is running.",
    method: "GET",
    path: "/status",
    access: "public",
    params: {},
    async run({ reads }) {
      const health = await reads.get("/health");
      return {
        pricesUpdatedAt: health.prices_updated_at,
        pricesAgeSeconds: health.prices_age_s,
        sync: health.prices_sync?.state ?? "unknown",
      };
    },
  },
  {
    name: "list_my_alerts",
    title: "My price alerts",
    description: "The price alerts of the caller's account, with the price of each item now.",
    method: "GET",
    path: "/me/alerts",
    access: "account",
    params: {},
    async run(ctx) {
      const { rows } = await marketRows(ctx.reads);
      const now = new Map(rows.map((row) => [row.url_name, row]));
      const items = (await account(ctx).alerts()).map(({ url_name, item_name, ...alert }) => ({
        ...itemRef({ url_name, item_name }),
        ...alert,
        price: price(now.get(url_name)?.sell),
      }));
      return { total: items.length, items };
    },
  },
  {
    name: "get_my_vault",
    title: "What my vault is worth",
    description: `The items the caller recorded in the site's vault, with quantity, current price and total value. ${UNITS}`,
    method: "GET",
    path: "/me/vault",
    access: "account",
    params: {},
    async run(ctx) {
      const { rows } = await marketRows(ctx.reads);
      const now = new Map(rows.map((row) => [row.url_name, row]));
      const items = (await account(ctx).vault()).map((entry) => {
        const row = now.get(entry.url_name);
        const each = price(row?.sell);
        return {
          ...itemRef(entry),
          quantity: entry.qty,
          price: each,
          value: each === null ? null : round(each * entry.qty),
          paidEach: entry.cost ?? null,
        };
      });
      return {
        total: items.length,
        totalValue: round(items.reduce((sum, one) => sum + (one.value ?? 0), 0)),
        withoutPrice: items.filter((one) => one.value === null).length,
        items: sortBy(items, (one) => one.value),
      };
    },
  },
  {
    name: "set_alert",
    title: "Create or change a price alert",
    description:
      "Tells the caller when the price of an item goes to a level or below it, or to a level or above it, through the channels of their account. It replaces the alert of that item.",
    method: "PUT",
    path: "/me/alerts/{slug}",
    access: "write",
    params: {
      ...slugParam("The item", "ash_prime_set"),
      below: { type: "number", minimum: 1, maximum: 1_000_000, description: "Alert at this price or lower." },
      above: { type: "number", minimum: 1, maximum: 1_000_000, description: "Alert at this price or higher." },
      nearLowest: { type: "boolean", default: false, description: "Alert when the average is within 3 % of the lowest ever seen." },
    },
    async run(ctx, { slug, below, above, nearLowest }) {
      if (below === undefined && above === undefined && !nearLowest) throw badRequest("Give below, above or nearLowest.");
      const { row } = await item(ctx, slug);
      await account(ctx).setAlert({
        url_name: row.url_name,
        item_name: row.item_name,
        below: below ?? null,
        above: above ?? null,
        nearLowest,
      });
      return { ...itemRef(row), below: below ?? null, above: above ?? null, nearLowest, price: price(row.sell) };
    },
  },
  {
    name: "delete_alert",
    title: "Delete a price alert",
    description: "Removes the price alert of one item. The item stays in the watchlist.",
    method: "DELETE",
    path: "/me/alerts/{slug}",
    access: "write",
    params: slugParam("The item", "ash_prime_set"),
    async run(ctx, { slug }) {
      const { row } = await item(ctx, slug);
      if (!(await account(ctx).deleteAlert(row.url_name))) throw notFound(`There is no alert for ${row.item_name}.`);
      return { ...itemRef(row), deleted: true };
    },
  },
];

function account(ctx: ReadContext): AccountReads {
  if (!ctx.account) throw new ApiError(401, "key_required", "This needs an account.");
  return ctx.account;
}

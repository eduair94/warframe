/**
 * @fileoverview Baro Ki'Teer: when he comes, what he sells, and whether it is worth its ducats
 * @module services/baro/BaroService
 *
 * Everything hangs from reads of `/baro`: the cache warmer asks for it every 45 seconds, so the world state is polled,
 * each visit is stored and new videos are found without a scheduler of their own. A source that does not answer never
 * empties the page: the last stored visit stands in, and `live: false` says so.
 */
import type {
  BaroBoard, BaroItem, BaroItemPage, BaroMarket, BaroNow, BaroPoint, BaroVisit,
} from '../../app/app/utils/baro-types';
import {
  ducatMarket, priceEffect, priceOf, returnPace, verdictOf, type CatalogueRow, type PricedDays,
} from './analysis';
import { knownPaths, pastWith, type BaroPast, type SoldItem } from './catalogue';
import { mongoBaroStore, type BaroStore, type MarketItem } from './store';
import { BARO_CHANNELS, feedUrl, parseFeed, videosOfVisit } from './videos';
import {
  NAMED_TRADER_URL, WORLD_STATE_URL, parseTrader, parseTraderNames, relayOf, type TraderVisit,
} from './worldState';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** The world state changes for him twice in two weeks: ask often only around those moments. */
const POLL_NEAR_MS = 50_000;
/** While the game does not answer, readers get what is stored instead of waiting for it one by one. */
const RETRY_MS = 50_000;
const POLL_FAR_MS = 10 * MINUTE;
const NEAR_MS = 30 * MINUTE;
const VIDEOS_HERE_MS = 15 * MINUTE;
const VIDEOS_AWAY_MS = 6 * 60 * MINUTE;
const EFFECT_KEEP_MS = 60 * MINUTE;
/** The price history starts in July 2026; older visits cannot be measured. */
const VISITS_MEASURED = 40;
const EXPECTED_SHOWN = 4;
const RELATED_SHOWN = 6;
const TIMEOUT_MS = 8_000;

export interface BaroSources {
  json(url: string): Promise<any>;
  text(url: string): Promise<string>;
  /** Every item of the site's catalogue, as `/` answers it. */
  catalogue(): Promise<CatalogueRow[]>;
}

async function get(url: string): Promise<Response> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { 'user-agent': 'TennoLedger/1.0 (+https://tennoledger.com)' },
  });
  if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}`);
  return response;
}

export const webSources = (catalogue: BaroSources['catalogue']): BaroSources => ({
  json: async (url) => (await get(url)).json(),
  text: async (url) => (await get(url)).text(),
  catalogue,
});

interface Trader {
  visit: TraderVisit | null;
  live: boolean;
}

interface Loaded {
  past: BaroPast;
  now: BaroNow;
  /** The visit whose wares the page shows: the one going on, or the last one. */
  stock: { date: string; current: boolean };
}

export class BaroService {
  private polled: { at: number; visit: TraderVisit | null } | null = null;
  private polling: Promise<Trader> | null = null;
  private failedAt = -Infinity;
  private videosAt = 0;
  private measured: { until: number; effect: BaroMarket['effect'] } | null = null;

  constructor(
    private readonly sources: BaroSources,
    private readonly store: BaroStore = mongoBaroStore,
    private readonly clock: () => number = Date.now
  ) {}

  async board(): Promise<BaroBoard> {
    const { past, now, stock } = await this.load();
    const slugs = [...past.items.values()].filter((item) => item.soldOn.includes(stock.date)).map((item) => item.slug);
    const [{ items, market }, videos] = await Promise.all([this.priced(past), this.videos(now, stock.date)]);
    return {
      ...now,
      generatedAt: new Date(this.clock()).toISOString(),
      stock: { ...stock, slugs, fresh: slugs.filter((slug) => isFirstTime(past.items.get(slug)!)) },
      items,
      market,
      videos,
    };
  }

  /** Null when Baro never sold it. */
  async item(slug: string): Promise<BaroItemPage | null> {
    const { past, now, stock } = await this.load();
    const sold = past.items.get(slug);
    if (!sold) return null;
    const [{ items, market }, [days]] = await Promise.all([this.priced(past), this.dailyPrices([sold])]);
    const item = items.find((one) => one.slug === slug)!;
    return {
      ...now,
      generatedAt: new Date(this.clock()).toISOString(),
      item,
      inStock: stock.current && sold.soldOn.includes(stock.date),
      soldOn: [...sold.soldOn].reverse(),
      points: days?.points ?? [],
      market,
      related: items
        .filter((one) => one.kind === item.kind && one.slug !== slug && one.traded === item.traded && !one.retired)
        .sort((a, b) => (b.lastSold ?? '').localeCompare(a.lastSold ?? '') || b.timesSold - a.timesSold)
        .slice(0, RELATED_SHOWN),
    };
  }

  private async load(): Promise<Loaded> {
    const nowMs = this.clock();
    const recorded = await this.store.visits();
    const { visit, live } = await this.trader(recorded, nowMs);
    const past = pastWith(recorded.filter((one) => one.date !== visit?.date).concat(visit ?? []));
    const here = !!visit && Date.parse(visit.startsAt) <= nowMs && Date.parse(visit.endsAt) > nowMs;
    // He has arrived but his wares are not published yet: the last visit stays on the page until they are.
    const current = here && visit!.wares.length > 0;
    return {
      past,
      now: {
        here,
        visit: visit ? describe(visit) : null,
        expected: expectedAfter(visit ?? recorded.reduce<TraderVisit | null>(latest, null), nowMs),
        live,
      },
      stock: { date: current ? visit!.date : past.visits.filter((date) => date !== (here ? visit!.date : '')).pop()!, current },
    };
  }

  /** The visit of the world state. Readers that arrive together share one request. */
  private async trader(recorded: TraderVisit[], nowMs: number): Promise<Trader> {
    const last = this.polled;
    const borders = last?.visit ? [last.visit.startsAt, last.visit.endsAt].map(Date.parse) : [];
    const near = !last?.visit || (borders[0] - NEAR_MS <= nowMs && nowMs <= borders[1] + NEAR_MS);
    if (last && nowMs - last.at < (near ? POLL_NEAR_MS : POLL_FAR_MS)) return { visit: last.visit, live: true };
    if (nowMs - this.failedAt < RETRY_MS) return { visit: storedVisit(recorded, nowMs), live: false };
    this.polling ??= this.poll(recorded, nowMs).finally(() => {
      this.polling = null;
    });
    return this.polling;
  }

  /** Asks the game, and stores the visit when it says something new. */
  private async poll(recorded: TraderVisit[], nowMs: number): Promise<Trader> {
    try {
      const visit = parseTrader(await this.sources.json(WORLD_STATE_URL), nowMs);
      if (visit) {
        await this.nameWares(visit, recorded.find((one) => one.date === visit.date));
        await this.remember(visit, recorded);
      }
      this.polled = { at: nowMs, visit };
      return { visit, live: true };
    } catch (error: any) {
      console.error('[baro] world state:', error?.message ?? error);
      this.failedAt = nowMs;
      return { visit: storedVisit(recorded, nowMs), live: false };
    }
  }

  /** The world state has paths, not names. Most are in the file; the rest are asked for once and stored. */
  private async nameWares(visit: TraderVisit, stored: TraderVisit | undefined): Promise<void> {
    const kept = new Map((stored?.wares ?? []).filter((ware) => ware.name).map((ware) => [ware.path, ware.name!]));
    for (const ware of visit.wares) if (kept.has(ware.path)) ware.name = kept.get(ware.path);
    const unnamed = visit.wares.filter((ware) => !ware.name && !knownPaths.has(ware.path.toLowerCase()));
    if (!unnamed.length) return;
    const names = await this.sources.json(NAMED_TRADER_URL).then(parseTraderNames).catch(() => new Map<string, string>());
    for (const ware of unnamed) {
      const name = names.get(ware.path.toLowerCase());
      if (name) ware.name = name;
    }
  }

  private async remember(visit: TraderVisit, recorded: TraderVisit[]): Promise<void> {
    const stored = recorded.find((one) => one.date === visit.date);
    // He takes his wares off the list as he leaves: what was stored stays.
    if (stored?.wares.length && !visit.wares.length) visit.wares = stored.wares;
    const same = (a: TraderVisit) => JSON.stringify([a.startsAt, a.endsAt, a.node, a.wares.map((w) => [w.path, w.ducats, w.credits, w.name ?? ''])]);
    if (stored && same(stored) === same(visit)) return;
    await this.store.saveVisit(visit);
  }

  private async priced(past: BaroPast): Promise<{ items: BaroItem[]; market: BaroMarket }> {
    const sold = [...past.items.values()];
    const [stored, ducats, effect] = await Promise.all([
      this.store.marketItems(sold.map((item) => item.slug)),
      // Without the catalogue the page still has dates, wares and prices.
      this.sources.catalogue().then(ducatMarket).catch(() => ({ ducatsPerPlatinum: null, parts: [] })),
      this.effect(past),
    ]);
    const market = new Map(stored.map((item) => [item.url_name, item]));
    const today = new Date(this.clock()).toISOString().slice(0, 10);
    return {
      items: sold.map((item) => describeItem(item, market.get(item.slug), ducats.ducatsPerPlatinum, today)),
      market: { ...ducats, effect },
    };
  }

  /** Walks the daily prices of every traded item, so it is kept for an hour: a day adds one point to each. */
  private async effect(past: BaroPast): Promise<BaroMarket['effect']> {
    if (this.measured && this.measured.until > this.clock()) return this.measured.effect;
    const effect = priceEffect(await this.dailyPrices([...past.items.values()]), past.visits.slice(-VISITS_MEASURED));
    this.measured = { until: this.clock() + EFFECT_KEEP_MS, effect };
    return effect;
  }

  private async dailyPrices(items: SoldItem[]): Promise<Array<PricedDays & { points: BaroPoint[] }>> {
    const bySlug = new Map(items.map((item) => [item.slug, item]));
    const histories = await this.store.histories([...bySlug.keys()]);
    return histories.map((history) => ({
      soldOn: bySlug.get(history.url_name)!.soldOn,
      points: (history.points ?? [])
        .map((point) => ({
          date: String(point.date).slice(0, 10),
          avg_price: Number(point.avg_price) || Number(point.sell) || 0,
          buy: Number(point.buy) || 0,
          sell: Number(point.sell) || 0,
        }))
        .filter((point) => point.avg_price > 0),
    }));
  }

  private async videos(now: BaroNow, stockDate: string) {
    const nowMs = this.clock();
    const since = new Date(Date.parse(stockDate)).toISOString();
    if (nowMs - this.videosAt > (now.here ? VIDEOS_HERE_MS : VIDEOS_AWAY_MS)) {
      this.videosAt = nowMs;
      const feeds = await Promise.allSettled(
        BARO_CHANNELS.map(async (channel) => parseFeed(await this.sources.text(feedUrl(channel.id)), channel))
      );
      const found = feeds.flatMap((feed) => (feed.status === 'fulfilled' ? feed.value : []));
      await this.store.saveVideos(found.filter((video) => video.publishedAt >= since));
    }
    return videosOfVisit(await this.store.videos(since), stockDate);
  }
}

/** The stored visit going on, or the next one. */
function storedVisit(recorded: TraderVisit[], nowMs: number): TraderVisit | null {
  return recorded
    .filter((one) => Date.parse(one.endsAt) > nowMs)
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0] ?? null;
}

const latest = (a: TraderVisit | null, b: TraderVisit): TraderVisit => (a && a.startsAt > b.startsAt ? a : b);

/** He comes every 14 days. After he leaves, the game may take a while to say when he comes back. */
function expectedAfter(visit: TraderVisit | null, nowMs: number): string[] {
  if (!visit) return [];
  const start = Date.parse(visit.startsAt);
  const next = Math.max(1, Math.floor((nowMs - start) / (14 * DAY)) + 1);
  return Array.from({ length: EXPECTED_SHOWN }, (_, index) => new Date(start + (next + index) * 14 * DAY).toISOString());
}

/** What he sells on every visit has no dates in the file, so its first recorded one is not its first. */
const isFirstTime = (item: SoldItem): boolean => item.soldOn.length === 1 && !item.always;

function describe(visit: TraderVisit): BaroVisit {
  return { date: visit.date, startsAt: visit.startsAt, endsAt: visit.endsAt, ...relayOf(visit.node) };
}

function describeItem(item: SoldItem, stored: MarketItem | undefined, ducatsPerPlatinum: number | null, today: string): BaroItem {
  const price = priceOf(stored?.market, item.kind === 'mod', stored?.priceUpdate);
  const ducatCost = ducatsPerPlatinum && item.ducats ? Math.round(item.ducats / ducatsPerPlatinum) : null;
  return {
    slug: item.slug,
    name: item.name,
    kind: item.kind,
    image: item.image ?? null,
    ducats: item.ducats,
    credits: item.credits,
    timesSold: item.soldOn.length,
    lastSold: item.soldOn[item.soldOn.length - 1] ?? null,
    ...returnPace(item.soldOn, today),
    seasonal: !!item.seasonal,
    retired: !!item.retired,
    always: !!item.always,
    traded: !!stored,
    price,
    ducatCost,
    verdict: verdictOf(!!stored, price, ducatCost),
  };
}

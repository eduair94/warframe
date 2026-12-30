/**
 * @fileoverview Cross-item market analytics derived from our own price history
 * @module services/MarketAnalyticsService
 *
 * Single Responsibility: turn the raw daily price-history series (one document
 * per item, see PriceHistoryService) plus the current item snapshot into a
 * compact per-item analytics record that the frontend can rank across the whole
 * catalogue.
 *
 * This is the data moat warframe.market does NOT expose: it only serves a
 * rolling 90-day window for ONE item at a time and never ranks items against
 * each other. We keep an unbounded daily series and compute movers, volatility,
 * all-time-low/high flags and trend for EVERY item in one pass.
 *
 * Pure computation only - no database or HTTP access. The caller (facade)
 * supplies the already-loaded items and history documents.
 */

import { PriceHistoryService } from './PriceHistoryService';

/** A stored daily price point (matches PriceHistoryService.IPricePoint) */
export interface IHistoryPoint {
  date: string; // 'YYYY-MM-DD'
  buy: number;
  sell: number;
  avg_price: number;
  volume: number;
}

/** A stored price-history document, one per item */
export interface IHistoryDoc {
  url_name: string;
  points?: IHistoryPoint[];
}

/** Minimal shape of an item needed for analytics (from the items collection) */
export interface IAnalyticsItemInput {
  id?: string;
  url_name: string;
  item_name: string;
  thumb?: string;
  tags?: string[];
  items_in_set?: Array<{ id?: string; url_name?: string; tags?: string[] }>;
  vaulted?: boolean;
  ducats?: number;
  market?: {
    buy?: number;
    sell?: number;
    volume?: number;
    avg_price?: number;
  };
}

/** One item's computed analytics, ready for the frontend */
export interface IItemAnalytics {
  url_name: string;
  item_name: string;
  thumb: string;
  tags: string[];
  /** null means the source has not confirmed this item's vault status. */
  vaulted: boolean | null;
  ducats: number;
  /** Current live snapshot (from the items collection, authoritative) */
  buy: number;
  sell: number;
  volume: number;
  avg_price: number;
  /** sell - buy (bid/ask spread) */
  spread: number;
  /** spread as a percentage of the sell price */
  spreadPct: number;
  /** How far the sell price sits below the average (positive = cheap right now) */
  discountPct: number;
  /** Number of daily history points available for this item */
  dataDays: number;
  /** Percent price change over the trailing window (null if not enough history) */
  change24h: number | null;
  change7d: number | null;
  change30d: number | null;
  /** Coefficient of variation over the whole series (null if < 3 points) */
  volatility: number | null;
  /** Overall direction across the whole stored series */
  trend: 'up' | 'down' | 'flat';
  /** All-time low / high price within the stored history (null if none) */
  atl: number | null;
  ath: number | null;
  /** Where the current price sits relative to the stored low / high */
  pctFromAtl: number | null;
  pctFromAth: number | null;
  /** Last up-to-30 daily prices, for a sparkline */
  spark: number[];
}

/** Below this magnitude a trend reads as "flat" rather than noise-driven up/down */
const FLAT_TREND_THRESHOLD_PERCENT = 1;
/** How many trailing points to expose for the sparkline */
const SPARK_POINTS = 30;
const MS_PER_DAY = 86_400_000;
/** Relics sell every few days: how old a sale may be and still stand in for a day without one */
const MIN_LOOKBACK_DAYS = 2;

export class MarketAnalyticsService {
  private static tagsOf(item: IAnalyticsItemInput): string[] {
    const clean = (tags: unknown): string[] => Array.isArray(tags)
      ? [...new Set(tags.filter((tag): tag is string => typeof tag === 'string').map(tag => tag.trim()).filter(Boolean))]
      : [];
    const direct = clean(item.tags);
    if (direct.length) return direct;
    // Stored v2 enrichment keeps tags on set members. Match this item rather
    // than borrowing the first sibling's category (e.g. a sentinel's weapon).
    const members = Array.isArray(item.items_in_set) ? item.items_in_set : [];
    const own = members.find(member => member?.url_name === item.url_name)
      ?? members.find(member => item.id && member?.id === item.id);
    return clean(own?.tags);
  }

  /**
   * The price a data point represents. avg_price (from completed trades) is the
   * truest signal; fall back to the sell order when there were no trades.
   */
  private static priceOf(p: { avg_price?: number; sell?: number }): number {
    const avg = Number(p.avg_price) || 0;
    if (avg > 0) return avg;
    return Number(p.sell) || 0;
  }

  /** The days with a price; the newest one carries what the row shows now, so both agree. */
  private static pricedDays(points: IHistoryPoint[], soldNow: number): IHistoryPoint[] {
    const newest = points[points.length - 1];
    return PriceHistoryService.pricedDays(
      newest && soldNow > 0 ? [...points.slice(0, -1), { ...newest, avg_price: soldNow }] : points
    );
  }

  /** Shifts an ISO 'YYYY-MM-DD' date string by -n days (string-comparable). */
  private static shiftDate(iso: string, days: number): string {
    const t = Date.parse(iso + 'T00:00:00Z');
    if (Number.isNaN(t)) return iso;
    return new Date(t - days * MS_PER_DAY).toISOString().slice(0, 10);
  }

  /**
   * Percent change of the newest price versus the price ~n days earlier.
   * Returns null when the series does not reach back far enough.
   */
  private static changeOverDays(points: IHistoryPoint[], n: number, today: string): number | null {
    if (points.length < 2) return null;
    const last = points[points.length - 1];
    // Not sold for days: there is no change to report, only an old one.
    if (last.date < MarketAnalyticsService.shiftDate(today, MIN_LOOKBACK_DAYS)) return null;
    const target = MarketAnalyticsService.shiftDate(last.date, n);
    // The series is oldest-first; if even the oldest point is newer than the
    // target date we simply don't have n days of history yet.
    if (points[0].date > target) return null;

    // Largest date <= target (the baseline closest to n days ago).
    let baseline: IHistoryPoint | null = null;
    for (const p of points) {
      if (p.date <= target) baseline = p;
      else break;
    }
    if (!baseline || baseline === last) return null;
    // A sale from months ago is not the price "a day ago": look back as far again, no further.
    if (baseline.date < MarketAnalyticsService.shiftDate(target, Math.max(n, MIN_LOOKBACK_DAYS))) return null;

    const from = MarketAnalyticsService.priceOf(baseline);
    const to = MarketAnalyticsService.priceOf(last);
    if (from <= 0) return null;
    return ((to - from) / from) * 100;
  }

  /** Coefficient of variation (stdev / mean) as a percent, over all points. */
  private static volatilityOf(prices: number[]): number | null {
    const valid = prices.filter((p) => p > 0);
    if (valid.length < 3) return null;
    const mean = valid.reduce((s, v) => s + v, 0) / valid.length;
    if (mean <= 0) return null;
    const variance = valid.reduce((s, v) => s + (v - mean) ** 2, 0) / valid.length;
    return (Math.sqrt(variance) / mean) * 100;
  }

  /**
   * Builds the analytics record for every item that has a current snapshot.
   * History is joined by url_name; items without stored history still get their
   * spread/discount columns (change/volatility/atl fields come back null).
   */
  static buildAnalytics(
    items: IAnalyticsItemInput[],
    historyDocs: IHistoryDoc[]
  ): { items: IItemAnalytics[]; maxHistoryDays: number } {
    const historyByUrl = new Map<string, IHistoryPoint[]>();
    let maxHistoryDays = 0;
    for (const doc of historyDocs) {
      if (!doc || !doc.url_name) continue;
      const pts = Array.isArray(doc.points) ? doc.points : [];
      historyByUrl.set(doc.url_name, pts);
      if (pts.length > maxHistoryDays) maxHistoryDays = pts.length;
    }

    const out: IItemAnalytics[] = [];
    for (const item of items) {
      if (!item || !item.url_name || !item.market) continue;
      const m = item.market;
      const buy = Number(m.buy) || 0;
      const sell = Number(m.sell) || 0;
      const volume = Number(m.volume) || 0;
      const avg_price = Number(m.avg_price) || 0;
      // Nothing tradeable to analyse.
      if (buy <= 0 && sell <= 0 && avg_price <= 0) continue;

      const spread = sell > 0 && buy > 0 ? sell - buy : 0;
      const spreadPct = sell > 0 ? (spread / sell) * 100 : 0;
      const curPrice = avg_price > 0 ? avg_price : sell;
      const discountPct = avg_price > 0 && sell > 0 ? ((avg_price - sell) / avg_price) * 100 : 0;

      const points = historyByUrl.get(item.url_name) || [];
      const today = points.length ? points[points.length - 1].date : '';
      const priced = MarketAnalyticsService.pricedDays(points, avg_price);
      const validPrices = priced.map((p) => MarketAnalyticsService.priceOf(p));

      // Today's price counts: below every stored day, it is the new low, not "-40% above the low".
      const seen = validPrices.length && curPrice > 0 ? [...validPrices, curPrice] : validPrices;
      const atl = seen.length ? Math.min(...seen) : null;
      // The high is a sale, never an ask: anyone can list a 10p relic at 443p. Without a sale
      // today there is no price to hold against it.
      const onlyAsked = avg_price <= 0 && points.some((p) => Number(p.avg_price) > 0);
      const highs = onlyAsked ? validPrices : seen;
      const ath = highs.length ? Math.max(...highs) : null;
      const pctFromAtl = atl && atl > 0 && curPrice > 0 ? ((curPrice - atl) / atl) * 100 : null;
      const pctFromAth = !onlyAsked && ath && ath > 0 && curPrice > 0 ? ((curPrice - ath) / ath) * 100 : null;

      let trend: 'up' | 'down' | 'flat' = 'flat';
      if (validPrices.length >= 2) {
        const first = validPrices[0];
        const last = validPrices[validPrices.length - 1];
        const pct = first > 0 ? ((last - first) / first) * 100 : 0;
        trend = Math.abs(pct) < FLAT_TREND_THRESHOLD_PERCENT ? 'flat' : pct > 0 ? 'up' : 'down';
      }

      out.push({
        url_name: item.url_name,
        item_name: item.item_name,
        thumb: item.thumb || '',
        tags: MarketAnalyticsService.tagsOf(item),
        vaulted: typeof item.vaulted === 'boolean' ? item.vaulted : null,
        ducats: Number(item.ducats) || 0,
        buy,
        sell,
        volume,
        avg_price,
        spread,
        spreadPct,
        discountPct,
        dataDays: points.length,
        change24h: MarketAnalyticsService.changeOverDays(priced, 1, today),
        change7d: MarketAnalyticsService.changeOverDays(priced, 7, today),
        change30d: MarketAnalyticsService.changeOverDays(priced, 30, today),
        volatility: MarketAnalyticsService.volatilityOf(validPrices),
        trend,
        atl,
        ath,
        pctFromAtl,
        pctFromAth,
        spark: validPrices.slice(-SPARK_POINTS).map((p) => Math.round(p)),
      });
    }

    return { items: out, maxHistoryDays };
  }
}

/** The arithmetic behind the advice of /baro. Data in, data out. */
import type { BaroMarket, BaroPoint, BaroPrice, BaroPriceEffect, BaroVerdict } from '../../app/app/utils/baro-types';

const DAY_MS = 86_400_000;
/** From here on every platform gets the same visits; before, PC and consoles had their own. */
const SHARED_VISITS_SINCE = '2022-07-29';

export const daysBetween = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
const addDays = (date: string, days: number): string => new Date(Date.parse(date) + days * DAY_MS).toISOString().slice(0, 10);

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[sorted.length >> 1];
}

/** How often an item comes back. Fewer than four visits say nothing, so there is no figure for them. */
export function returnPace(soldOn: string[], today: string): { usualGapDays: number | null; lateness: number | null } {
  const recent = soldOn.filter((date) => date >= SHARED_VISITS_SINCE);
  if (recent.length < 4) return { usualGapDays: null, lateness: null };
  const usualGapDays = median(recent.slice(1).map((date, index) => daysBetween(recent[index], date)))!;
  const lateness = usualGapDays > 0 ? daysBetween(recent[recent.length - 1], today) / usualGapDays : null;
  return { usualGapDays, lateness: lateness === null ? null : Math.round(lateness * 100) / 100 };
}

export interface CatalogueRow {
  url_name: string;
  item_name: string;
  ducats?: number | null;
  market?: { sell?: number; avg_price?: number; volume?: number } | null;
}

const MIN_PART_VOLUME = 20;
const MIN_PART_DUCATS = 45;
const PARTS_SHOWN = 6;

/**
 * What a ducat costs. Among the Prime parts that sell every day, the rate of the best quarter: the very best offer is
 * one copy that is gone in a minute, and the median is what somebody pays who does not look for a price.
 */
export function ducatMarket(rows: CatalogueRow[]): Pick<BaroMarket, 'ducatsPerPlatinum' | 'parts'> {
  const parts = rows
    .filter((row) => !/_set$/.test(row.url_name) && Number(row.ducats) >= MIN_PART_DUCATS)
    .map((row) => ({
      slug: row.url_name,
      name: row.item_name,
      ducats: Number(row.ducats),
      price: Number(row.market?.avg_price) || Number(row.market?.sell) || 0,
      volume: Number(row.market?.volume) || 0,
    }))
    .filter((part) => part.price > 0 && part.volume >= MIN_PART_VOLUME)
    .sort((a, b) => b.ducats / b.price - a.ducats / a.price);
  const quarter = parts[Math.floor(parts.length / 4)];
  return {
    ducatsPerPlatinum: quarter ? Math.round((quarter.ducats / quarter.price) * 10) / 10 : null,
    parts: parts
      .slice(0, PARTS_SHOWN)
      .map(({ slug, name, ducats, price }) => ({ slug, name, ducats, price: Math.round(price * 10) / 10 })),
  };
}

/** The stored market of an item, as the price sync writes it. */
export interface StoredMarket {
  sell?: number;
  avg_price?: number;
  volume?: number;
  rankPrices?: { ranks?: Array<{ rank?: number; ask?: number; avg_price?: number; volume?: number }> } | null;
}

/** Baro sells mods at rank 0, while the headline price of a mod is the one at its highest rank. */
export function priceOf(market: StoredMarket | null | undefined, isMod: boolean, updatedAt: unknown): BaroPrice | null {
  if (!market) return null;
  const ranks = market.rankPrices?.ranks ?? [];
  const ranked = ranks.length > 1;
  // A mod whose ranks we do not hold: its price is the maxed one, which is not what Baro sells.
  if (isMod && !ranked) return null;
  const sold = ranked ? ranks[0] : { ask: market.sell, avg_price: market.avg_price, volume: market.volume };
  const ask = Number(sold.ask) || 0;
  const average = Number(sold.avg_price) || 0;
  const volume = Number(sold.volume) || 0;
  const bySales = average > 0 && volume > 0;
  const top = ranked ? ranks[ranks.length - 1] : null;
  const maxed = top ? Number(top.avg_price) || Number(top.ask) || 0 : 0;
  if (!bySales && !ask) return null;
  return {
    resale: Math.round(bySales ? average : ask),
    basis: bySales ? 'sales' : 'ask',
    volume,
    ask,
    maxed: maxed ? Math.round(maxed) : null,
    updatedAt: updatedAt ? new Date(updatedAt as string).toISOString() : null,
  };
}

/** A month after a visit the price is still 15 to 20 % down: the margin has to survive that. */
const CLEAR_GAIN = 1.25;
const CLEARLY_CHEAPER = 0.75;
const SELLS_WELL = 5;

export function verdictOf(traded: boolean, price: BaroPrice | null, ducatCost: number | null): BaroVerdict {
  if (!traded) return 'collect';
  if (!price || !ducatCost) return 'unpriced';
  const fromPlayers = price.ask ? Math.min(price.ask, price.resale) : price.resale;
  if (fromPlayers <= ducatCost * CLEARLY_CHEAPER) return 'market';
  if (price.resale < ducatCost * CLEAR_GAIN) return 'even';
  return price.basis === 'sales' && price.volume >= SELLS_WELL ? 'profit' : 'slow';
}

export interface PricedDays {
  soldOn: string[];
  points: Array<Pick<BaroPoint, 'date' | 'avg_price'>>;
}

const MIN_BASE_PRICE = 8;
const MIN_BASE_DAYS = 5;
const MIN_SAMPLES = 20;
/** Another visit with the same item this close would mix two drops. */
const APART_DAYS = 21;

/** The price before a visit, a week after it and a month after it; null when a stretch has no sales. */
export function aroundVisit({ soldOn, points }: PricedDays, visit: string) {
  const near = soldOn.some((date) => date !== visit && Math.abs(daysBetween(date, visit)) < APART_DAYS);
  if (near) return null;
  const priceOn = new Map(points.map((point) => [point.date, point.avg_price]));
  const stretch = (from: number, to: number): number[] => {
    const found: number[] = [];
    for (let day = from; day <= to; day++) {
      const price = priceOn.get(addDays(visit, day));
      if (price) found.push(price);
    }
    return found;
  };
  const before = stretch(-21, -3);
  const base = median(before);
  if (!base || before.length < MIN_BASE_DAYS || base < MIN_BASE_PRICE) return null;
  return { before: base, week: median(stretch(5, 9)), month: median(stretch(26, 32)) };
}

export function priceEffect(items: PricedDays[], visits: string[]): BaroPriceEffect | null {
  const week: number[] = [];
  const month: number[] = [];
  for (const item of items) {
    for (const visit of visits) {
      if (!item.soldOn.includes(visit)) continue;
      const prices = aroundVisit(item, visit);
      if (!prices) continue;
      if (prices.week) week.push(prices.week / prices.before - 1);
      if (prices.month) month.push(prices.month / prices.before - 1);
    }
  }
  if (week.length < MIN_SAMPLES || month.length < MIN_SAMPLES) return null;
  const rounded = (values: number[]) => Math.round(median(values)! * 100) / 100;
  return { samples: week.length, afterWeek: rounded(week), afterMonth: rounded(month) };
}

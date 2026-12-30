/** What the API answers at /baro and /baro/:slug. Shared by both apps (services/baro), so this file only holds types. */

export type BaroKind = 'mod' | 'weapon' | 'relic' | 'cosmetic' | 'decoration' | 'other';

/**
 * What the numbers say about one item:
 *  - profit    sells between players for clearly more than its ducats cost
 *  - slow      the same, but hardly anybody bought one in 48 hours
 *  - even      about the same either way
 *  - market    another player sells it for clearly less than its ducats cost
 *  - unpriced  it can be traded, but there is no price to judge
 *  - collect   it cannot be traded: only Baro sells it
 */
export type BaroVerdict = 'profit' | 'slow' | 'even' | 'market' | 'unpriced' | 'collect';

export interface BaroPrice {
  /** Platinum for one as Baro sells it (a mod at rank 0): average of the sales of 48 hours, or else the lowest ask. */
  resale: number;
  basis: 'sales' | 'ask';
  /** Copies sold in 48 hours, as Baro sells it. */
  volume: number;
  /** Lowest ask right now; 0 when nobody sells one. */
  ask: number;
  /** A mod at its highest rank; null for the rest. */
  maxed: number | null;
  updatedAt: string | null;
}

export interface BaroItem {
  slug: string;
  name: string;
  kind: BaroKind;
  /** File name in WFCD's picture folder. */
  image: string | null;
  ducats: number;
  credits: number;
  /** Known visits that brought it. */
  timesSold: number;
  lastSold: string | null;
  /** Median days between two visits that brought it, since the visits are the same on every platform. */
  usualGapDays: number | null;
  /** Days since it last came, over its usual gap: above 1, it is late. */
  lateness: number | null;
  seasonal: boolean;
  retired: boolean;
  /** Always in the shop. */
  always: boolean;
  traded: boolean;
  price: BaroPrice | null;
  /** What its ducats cost in platinum, buying Prime parts to exchange. */
  ducatCost: number | null;
  verdict: BaroVerdict;
}

export interface BaroVisit {
  /** Day it starts, YYYY-MM-DD: the key of the visit. */
  date: string;
  startsAt: string;
  endsAt: string;
  relay: string | null;
  planet: string | null;
}

export interface BaroVideo {
  id: string;
  title: string;
  channel: string;
  language: string;
  publishedAt: string;
}

/** What happens to the price between players after Baro brings an item, over every visit we could measure. */
export interface BaroPriceEffect {
  /** Visits of one item each that were measured. */
  samples: number;
  /** Change against the three weeks before, as a fraction: -0.3 is 30 % less. */
  afterWeek: number;
  afterMonth: number;
}

export interface BaroPoint {
  date: string;
  /** Average of the day's sales; the lowest ask on a day without sales. */
  avg_price: number;
  buy: number;
  sell: number;
}

export interface BaroMarket {
  /** Ducats that one platinum buys through Prime parts. */
  ducatsPerPlatinum: number | null;
  parts: Array<{ slug: string; name: string; ducats: number; price: number }>;
  effect: BaroPriceEffect | null;
}

export interface BaroNow {
  here: boolean;
  /** The visit going on, or the next one; null while its date is not known. */
  visit: BaroVisit | null;
  /** Dates after that one, every two weeks. Baro sometimes comes sooner. */
  expected: string[];
  /** The world state answered in this read; false: these are the last dates we stored. */
  live: boolean;
}

export interface BaroBoard extends BaroNow {
  generatedAt: string;
  /** What he sells now, or sold last time. */
  stock: { date: string; current: boolean; slugs: string[]; fresh: string[] };
  items: BaroItem[];
  market: BaroMarket;
  videos: BaroVideo[];
}

export interface BaroItemPage extends BaroNow {
  generatedAt: string;
  item: BaroItem;
  /** Sold in the visit going on. */
  inStock: boolean;
  /** Every known visit that brought it, the newest first. */
  soldOn: string[];
  /** Daily price between players, the oldest first. Mods: at their highest rank. */
  points: BaroPoint[];
  market: BaroMarket;
  related: BaroItem[];
}

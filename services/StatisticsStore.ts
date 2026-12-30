/**
 * @fileoverview Keeps the last 48-hour statistics of each item, so a price refresh does not ask for them again
 * @module services/StatisticsStore
 *
 * The price sync waits for its request budget, not for the CPU (2026-12-30: 1.9 % of one core, 17 items a minute).
 * Every refresh spent two requests: the orders, which change by the minute, and the statistics, a 48-hour total
 * that a few hours hardly move. Reusing the total frees half of the budget for orders.
 *
 * The total also decides which orders are believable (OrderCalculator's fence). When the market jumps, an old average
 * would throw good orders out, so a stored one that changes the price is only trusted for an hour.
 *
 * They live in the database, not in memory: the process restarts every 6 hours and at every deploy.
 */
import type { Collection } from 'mongodb';
import type { IStatisticsDataPoint } from './StatisticsCalculator';
import { DEFAULT_PRICE_REFRESH_POLICY } from './PriceRefreshScheduler';

export const STATISTICS_COLLECTION = 'warframe-item-statistics';

const HOUR = 60 * 60_000;
/** Not older than the ones shown before this store: 2 h for a busy item, 4 h for the others (2026-12-30). */
const LIQUID_MAX_AGE_MS = 2 * HOUR;
const MAX_AGE_MS = 4 * HOUR;
/** For an average that decides the price. */
const DECIDING_MAX_AGE_MS = HOUR;
/** Rows of items that left the market go away by themselves. */
const KEEP_SECONDS = 7 * 24 * 60 * 60;

export interface StatisticsStore {
  /** The last points of an item and how old they are, or null. */
  read(urlName: string): Promise<{ points: IStatisticsDataPoint[]; ageMs: number } | null>;
  write(urlName: string, points: IStatisticsDataPoint[]): Promise<void>;
}

export interface StoredStatistics {
  _id: string;
  at: Date;
  points: IStatisticsDataPoint[];
}

/** How old stored statistics may be, for an item with this 48-hour volume. */
export function statisticsMaxAgeMs(volume: number, decidesPrice: boolean): number {
  if (decidesPrice) return DECIDING_MAX_AGE_MS;
  return volume >= DEFAULT_PRICE_REFRESH_POLICY.liquidVolume ? LIQUID_MAX_AGE_MS : MAX_AGE_MS;
}

export function createStatisticsStore(
  collection: Pick<Collection<StoredStatistics>, 'findOne' | 'updateOne' | 'createIndex'>,
  now: () => number = () => Date.now()
): StatisticsStore {
  let indexed: Promise<unknown> | undefined;
  return {
    async read(urlName) {
      const row = await collection.findOne({ _id: urlName });
      return row && { points: row.points, ageMs: now() - row.at.getTime() };
    },
    async write(urlName, points) {
      await collection.updateOne({ _id: urlName }, { $set: { at: new Date(now()), points } }, { upsert: true });
      // After the write, and again next time if it failed: the index only cleans up.
      indexed ??= collection.createIndex({ at: 1 }, { expireAfterSeconds: KEEP_SECONDS });
      await indexed.catch((error) => {
        indexed = undefined;
        throw error;
      });
    },
  };
}

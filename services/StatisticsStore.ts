/**
 * @fileoverview Keeps the last 48-hour statistics of each item, so a price refresh does not ask for them again
 * @module services/StatisticsStore
 *
 * The price sync waits for its request budget, not for the CPU (2026-12-30: 1.9 % of one core, 17 items a minute).
 * Every refresh spent two requests: the orders, which change by the minute, and the statistics, a 48-hour total
 * that a few hours hardly move. Reusing the total frees half of the budget for orders.
 *
 * They live in the database, not in memory: the process restarts every 6 hours and at every deploy.
 */
import type { Collection } from 'mongodb';
import type { IStatisticsDataPoint } from './StatisticsCalculator';
import { DEFAULT_PRICE_REFRESH_POLICY } from './PriceRefreshScheduler';

export const STATISTICS_COLLECTION = 'warframe-item-statistics';

const HOUR = 60 * 60_000;
/** A busy item's total moves faster. */
const LIQUID_MAX_AGE_MS = 4 * HOUR;
const MAX_AGE_MS = 12 * HOUR;
/** Rows of items that left the market go away by themselves. */
const KEEP_SECONDS = 7 * 24 * 60 * 60;

export interface StatisticsStore {
  /** The stored points while they are recent enough for an item with this 48-hour volume; otherwise null. */
  read(urlName: string, volume: number): Promise<IStatisticsDataPoint[] | null>;
  write(urlName: string, points: IStatisticsDataPoint[]): Promise<void>;
}

export interface StoredStatistics {
  _id: string;
  at: Date;
  points: IStatisticsDataPoint[];
}

export function statisticsMaxAgeMs(volume: number): number {
  return volume >= DEFAULT_PRICE_REFRESH_POLICY.liquidVolume ? LIQUID_MAX_AGE_MS : MAX_AGE_MS;
}

export function createStatisticsStore(
  collection: Pick<Collection<StoredStatistics>, 'findOne' | 'updateOne' | 'createIndex'>,
  now: () => number = () => Date.now()
): StatisticsStore {
  let indexed: Promise<unknown> | undefined;
  return {
    async read(urlName, volume) {
      const row = await collection.findOne({ _id: urlName });
      return row && now() - row.at.getTime() < statisticsMaxAgeMs(volume) ? row.points : null;
    },
    async write(urlName, points) {
      await (indexed ??= collection.createIndex({ at: 1 }, { expireAfterSeconds: KEEP_SECONDS }));
      await collection.updateOne({ _id: urlName }, { $set: { at: new Date(now()), points } }, { upsert: true });
    },
  };
}

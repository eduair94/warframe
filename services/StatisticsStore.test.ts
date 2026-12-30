import { describe, expect, it, jest } from '@jest/globals';
import { MarketService } from './MarketService';
import { createStatisticsStore, statisticsMaxAgeMs, StatisticsStore, StoredStatistics } from './StatisticsStore';

const HOUR = 60 * 60_000;
const POINT = { datetime: '2026-12-30T00:00:00Z', volume: 30, avg_price: 12, id: 'a' } as any;
const ORDERS = { data: [
  { type: 'sell', platinum: 14, quantity: 1, user: { status: 'ingame' } },
  { type: 'buy', platinum: 10, quantity: 1, user: { status: 'ingame' } },
] };

function database() {
  const rows = new Map<string, StoredStatistics>();
  const collection: any = {
    findOne: jest.fn(async ({ _id }: any) => rows.get(_id) ?? null),
    updateOne: jest.fn(async ({ _id }: any, { $set }: any) => { rows.set(_id, { _id, ...$set }); }),
    createIndex: jest.fn(async () => 'at_1'),
  };
  return { rows, collection };
}

function market(store: StatisticsStore) {
  const asked: string[] = [];
  const http: any = {
    get: jest.fn(async (url: string) => {
      asked.push(url.includes('/statistics') ? 'statistics' : 'orders');
      return url.includes('/statistics') ? { payload: { statistics_closed: { '48hours': [POINT] } } } : ORDERS;
    }),
    post: jest.fn(), addRandomDelay: jest.fn(async () => {}),
  };
  const service = new MarketService(http, {
    ordersMinDelay: 0, ordersMaxDelay: 0, statsMinDelay: 0, statsMaxDelay: 0, fetchStatistics: true, statisticsStore: store,
  });
  return { asked, refresh: (volume?: number) => service.getItemPrices({ url_name: 'forma_blueprint', market: { volume } }) };
}

describe('StatisticsStore', () => {
  it('asks again after 4 hours for a busy item and after 12 for the others', async () => {
    let now = 1_000 * HOUR;
    const store = createStatisticsStore(database().collection, () => now);
    expect(await store.read('x', 0)).toBeNull();
    await store.write('x', [POINT]);
    now += 4 * HOUR - 1;
    expect(await store.read('x', 20)).toEqual([POINT]);
    now += 1;
    expect(await store.read('x', 20)).toBeNull();
    expect(await store.read('x', 19)).toEqual([POINT]);
    now += 8 * HOUR;
    expect(await store.read('x', 19)).toBeNull();
    expect([statisticsMaxAgeMs(20), statisticsMaxAgeMs(19)]).toEqual([4 * HOUR, 12 * HOUR]);
  });

  it('creates its index once', async () => {
    const { collection } = database();
    const store = createStatisticsStore(collection);
    await Promise.all([store.write('a', []), store.write('b', [])]);
    expect(collection.createIndex).toHaveBeenCalledTimes(1);
  });
});

describe('a price refresh with stored statistics', () => {
  it('spends one request the second time, and answers the same', async () => {
    const { asked, refresh } = market(createStatisticsStore(database().collection));
    const first = await refresh();
    const second = await refresh(first.volume);
    expect(asked).toEqual(['orders', 'statistics', 'orders']);
    expect(second).toEqual(first);
    expect(second).toMatchObject({ sell: 14, buy: 10, volume: 30, avg_price: 12 });
  });

  it('an item with no trades is also remembered', async () => {
    const { rows, collection } = database();
    rows.set('forma_blueprint', { _id: 'forma_blueprint', at: new Date(), points: [] });
    const { asked, refresh } = market(createStatisticsStore(collection));
    expect((await refresh()).volume).toBe(0);
    expect(asked).toEqual(['orders']);
  });

  it('a database that does not answer costs the extra request, not the price', async () => {
    const down = async () => { throw new Error('tunnel down'); };
    const { asked, refresh } = market({ read: down, write: down });
    expect(await refresh()).toMatchObject({ sell: 14, volume: 30 });
    expect(asked).toEqual(['orders', 'statistics']);
  });
});

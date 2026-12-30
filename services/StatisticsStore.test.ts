import { describe, expect, it, jest } from '@jest/globals';
import { MarketService } from './MarketService';
import { createStatisticsStore, StatisticsStore, StoredStatistics } from './StatisticsStore';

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
  const answers = { orders: ORDERS as any, points: [POINT] as any[] | Error };
  const http: any = {
    get: jest.fn(async (url: string) => {
      asked.push(url.includes('/statistics') ? 'statistics' : 'orders');
      if (!url.includes('/statistics')) return answers.orders;
      if (answers.points instanceof Error) throw answers.points;
      return { payload: { statistics_closed: { '48hours': answers.points } } };
    }),
    post: jest.fn(), addRandomDelay: jest.fn(async () => {}),
  };
  const service = new MarketService(http, {
    ordersMinDelay: 0, ordersMaxDelay: 0, statsMinDelay: 0, statsMaxDelay: 0, fetchStatistics: true, statisticsStore: store,
  });
  return { asked, answers, refresh: () => service.getItemPrices({ url_name: 'forma_blueprint' }) };
}

describe('StatisticsStore', () => {
  it('gives the last points and their age', async () => {
    let now = 1_000 * HOUR;
    const store = createStatisticsStore(database().collection, () => now);
    expect(await store.read('x')).toBeNull();
    await store.write('x', [POINT]);
    now += HOUR;
    expect(await store.read('x')).toEqual({ points: [POINT], ageMs: HOUR });
  });

  it('keeps the points when the index fails, and tries the index again', async () => {
    const { rows, collection } = database();
    collection.createIndex.mockRejectedValueOnce(new Error('tunnel cut'));
    const store = createStatisticsStore(collection);
    await expect(store.write('a', [POINT])).rejects.toThrow('tunnel cut');
    await store.write('b', []);
    expect([...rows.keys()]).toEqual(['a', 'b']);
    expect(collection.createIndex).toHaveBeenCalledTimes(2);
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
    const second = await refresh();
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

  it.each([[30, 2], [5, 4]])('with %i trades in 48 hours it asks again after %i hours', async (volume, hours) => {
    let now = 1_000 * HOUR;
    const { asked, answers, refresh } = market(createStatisticsStore(database().collection, () => now));
    answers.points = [{ ...POINT, volume }];
    await refresh();
    now += hours * HOUR - 1;
    await refresh();
    expect(asked).toEqual(['orders', 'statistics', 'orders']);
    now += 1;
    await refresh();
    expect(asked.slice(3)).toEqual(['orders', 'statistics']);
  });

  describe('when the market jumps', () => {
    const jumped = { data: [
      ...[42, 43, 45].map((platinum) => ({ type: 'sell', platinum, quantity: 1, user: { status: 'ingame' } })),
      ...[38, 37, 36, 12].map((platinum) => ({ type: 'buy', platinum, quantity: 1, user: { status: 'ingame' } })),
    ] };
    async function afterTheJump(minutes: number, points: any) {
      let now = 1_000 * HOUR;
      const f = market(createStatisticsStore(database().collection, () => now));
      f.answers.points = [{ ...POINT, volume: 5, avg_price: 10 }];
      await f.refresh();
      now += minutes * 60_000;
      Object.assign(f.answers, { orders: jumped, points });
      return { price: await f.refresh(), asked: f.asked.slice(2) };
    }

    it('an average older than an hour that would hide the best buyer is asked for again', async () => {
      const { price, asked } = await afterTheJump(60, [{ ...POINT, volume: 500, avg_price: 40 }]);
      expect(asked).toEqual(['orders', 'statistics']);
      expect(price).toMatchObject({ buy: 38, sell: 42, volume: 500, avg_price: 40 });
    });

    it('also when it would only hide the best buyers of the list', async () => {
      const online = { data: jumped.data.map((o) => (o.type === 'buy' && o.platinum > 12 ? { ...o, user: { status: 'online' } } : o)) };
      let now = 1_000 * HOUR;
      const { asked, answers, refresh } = market(createStatisticsStore(database().collection, () => now));
      answers.points = [{ ...POINT, volume: 5, avg_price: 10 }];
      await refresh();
      now += HOUR;
      Object.assign(answers, { orders: online, points: [{ ...POINT, volume: 500, avg_price: 40 }] });
      const { topOrders } = await refresh();
      expect(asked.slice(2)).toEqual(['orders', 'statistics']);
      expect(topOrders?.buy.map((o: { platinum: number }) => o.platinum)).toEqual([38, 37, 36, 12]);
    });

    it('and when that request fails, the live orders decide', async () => {
      const { price } = await afterTheJump(60, new Error('statistics 500'));
      expect(price).toMatchObject({ buy: 38, sell: 42 });
    });
  });

  it('a database that does not answer costs the extra request, not the price', async () => {
    const down = async () => { throw new Error('tunnel down'); };
    const { asked, refresh } = market({ read: down, write: down });
    expect(await refresh()).toMatchObject({ sell: 14, volume: 30 });
    expect(asked).toEqual(['orders', 'statistics']);
  });
});

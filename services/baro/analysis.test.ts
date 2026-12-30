import { describe, expect, it } from '@jest/globals';
import type { BaroPrice, BaroVerdict } from '../../app/app/utils/baro-types';
import { aroundVisit, ducatMarket, priceEffect, priceOf, returnPace, verdictOf } from './analysis';

const day = (from: string, days: number) => new Date(Date.parse(from) + days * 86_400_000).toISOString().slice(0, 10);

describe('how often an item comes back', () => {
  it('is the usual gap between visits, and how much of it has passed', () => {
    expect(returnPace(['2025-01-01', '2025-03-01', '2025-05-01', '2025-07-01'], '2025-10-31')).toEqual({ usualGapDays: 61, lateness: 2 });
  });

  it('has no figure for few visits, or for those from when each platform had its own', () => {
    const none = { usualGapDays: null, lateness: null };
    expect(returnPace(['2025-01-01', '2025-03-01', '2025-05-01'], '2025-10-31')).toEqual(none);
    expect(returnPace(['2019-01-01', '2020-01-01', '2021-01-01', '2025-05-01'], '2025-10-31')).toEqual(none);
    expect(returnPace([], '2025-10-31')).toEqual(none);
  });
});

describe('what a ducat costs', () => {
  const part = (slug: string, ducats: number, avg_price: number, volume = 50) => ({ url_name: slug, item_name: slug, ducats, market: { avg_price, volume } });

  it('is the rate of the best quarter of the parts that sell', () => {
    const market = ducatMarket([part('a', 100, 10), part('b', 100, 20), part('c', 100, 25), part('d', 100, 50)]);
    expect(market.ducatsPerPlatinum).toBe(5);
    expect(market.parts.map((one) => one.slug)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('leaves out sets, parts nobody buys, cheap parts and parts without a price', () => {
    const rows = [part('a_set', 100, 1), part('slow', 100, 1, 3), part('small', 15, 1), { url_name: 'none', item_name: 'x', ducats: 100, market: null }];
    expect(ducatMarket(rows)).toEqual({ ducatsPerPlatinum: null, parts: [] });
  });
});

describe('the price of what he sells', () => {
  const ranks = [{ rank: 0, ask: 35, avg_price: 41.6, volume: 12 }, { rank: 10, ask: 90, avg_price: 107, volume: 30 }];

  it('is the one of the unranked mod, with the maxed one beside it', () => {
    expect(priceOf({ sell: 90, avg_price: 107, volume: 30, rankPrices: { ranks } }, true, '2026-12-30T10:00:00Z')).toEqual({
      resale: 42, basis: 'sales', volume: 12, ask: 35, maxed: 107, updatedAt: '2026-12-30T10:00:00.000Z',
    });
  });

  it('is unknown for a mod without its ranks: the headline price is the maxed one', () => {
    expect(priceOf({ sell: 90, avg_price: 107, volume: 30 }, true, null)).toBeNull();
  });

  it('falls back to the cheapest offer when nobody bought', () => {
    expect(priceOf({ sell: 30, avg_price: 0, volume: 0 }, false, null)).toMatchObject({ resale: 30, basis: 'ask', maxed: null, updatedAt: null });
    expect(priceOf({ sell: 0 }, false, null)).toBeNull();
    expect(priceOf(null, false, null)).toBeNull();
  });
});

describe('the advice', () => {
  const price = (resale: number, ask = resale, volume = 20, basis: 'sales' | 'ask' = 'sales') => ({ resale, ask, volume, basis, maxed: null, updatedAt: null });

  const cases: Array<[BaroVerdict, boolean, BaroPrice | null, number | null]> = [
    ['collect', false, null, 40],
    ['unpriced', true, null, 40],
    ['unpriced', true, price(50), null],
    ['market', true, price(30), 40],
    ['market', true, price(60, 25), 40],
    ['even', true, price(45), 40],
    ['profit', true, price(50), 40],
    ['slow', true, price(50, 50, 4), 40],
    ['slow', true, price(50, 50, 0, 'ask'), 40],
  ];
  it.each(cases)('is %s (traded %s, price %j, cost %s)', (verdict, traded, itemPrice, cost) => {
    expect(verdictOf(traded, itemPrice, cost)).toBe(verdict);
  });
});

describe('what a visit does to the price', () => {
  const visit = '2026-09-04';
  const points = (level: (offset: number) => number) =>
    Array.from({ length: 60 }, (_, index) => ({ date: day(visit, index - 25), avg_price: level(index - 25) }));
  const drops = (offset: number) => (offset < 0 ? 100 : offset < 20 ? 70 : 80);

  it('compares the weeks before with a week and a month after', () => {
    expect(aroundVisit({ soldOn: [visit], points: points(drops) }, visit)).toEqual({ before: 100, week: 70, month: 80 });
  });

  it('says nothing when another visit is close, when the item is cheap or when there are few days', () => {
    expect(aroundVisit({ soldOn: [visit, day(visit, 14)], points: points(drops) }, visit)).toBeNull();
    expect(aroundVisit({ soldOn: [visit], points: points(() => 5) }, visit)).toBeNull();
    expect(aroundVisit({ soldOn: [visit], points: points(drops).slice(20) }, visit)).toBeNull();
  });

  it('is measured over twenty cases or not at all', () => {
    const items = (count: number) => Array.from({ length: count }, () => ({ soldOn: [visit], points: points(drops) }));
    expect(priceEffect(items(20), [visit])).toEqual({ samples: 20, afterWeek: -0.3, afterMonth: -0.2 });
    expect(priceEffect(items(19), [visit])).toBeNull();
  });
});

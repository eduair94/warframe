import { IAnalyticsItemInput, MarketAnalyticsService } from './MarketAnalyticsService';

const base: IAnalyticsItemInput = {
  id: 'frost', url_name: 'frost_prime_set', item_name: 'Frost Prime Set',
  market: { sell: 100, buy: 90, avg_price: 95, volume: 20 },
};
const build = (patch: Partial<IAnalyticsItemInput> = {}) =>
  MarketAnalyticsService.buildAnalytics([{ ...base, ...patch }], []).items[0];

describe('analytics source metadata', () => {
  it('recovers the matching nested category independently of sibling order', () => {
    const own = { id: 'frost', url_name: base.url_name, tags: ['prime', 'warframe'] };
    const other = { id: 'other', url_name: 'weapon_prime_set', tags: ['primary'] };
    for (const members of [[other, own], [own, other]]) {
      expect(build({ items_in_set: members }).tags).toEqual(['prime', 'warframe']);
    }
  });
  it('matches legacy entries by stable id without borrowing unrelated members', () => {
    expect(build({ items_in_set: [{ id: 'frost', tags: ['warframe'] }] }).tags).toEqual(['warframe']);
    expect(build({ items_in_set: [{ id: 'other', tags: ['primary'] }] }).tags).toEqual([]);
    expect(build({ id: undefined, items_in_set: [{ tags: ['primary'] }] }).tags).toEqual([]);
  });
  it('retains direct tags and falls back when they are empty', () => {
    const items_in_set = [{ url_name: base.url_name, tags: ['warframe'] }];
    expect(build({ tags: ['prime'], items_in_set }).tags).toEqual(['prime']);
    expect(build({ tags: [], items_in_set }).tags).toEqual(['warframe']);
  });
  it('handles malformed and duplicate metadata without changing input', () => {
    const patch = { tags: [null, ' prime ', 'prime', 3], items_in_set: null } as any;
    const original = JSON.stringify(patch);
    expect(build(patch).tags).toEqual(['prime']);
    expect(JSON.stringify(patch)).toBe(original);
    expect(build({ tags: null, items_in_set: [null] } as any).tags).toEqual([]);
  });
  it('distinguishes unknown vault status from explicit true and false', () => {
    for (const vaulted of [true, false]) expect(build({ vaulted }).vaulted).toBe(vaulted);
    for (const vaulted of [undefined, null, 'false', 0]) expect(build({ vaulted } as any).vaulted).toBeNull();
  });
  it("counts today's price in the all-time low and high", () => {
    const history = [{ url_name: base.url_name, points: [1, 2].map((day) => ({ date: `2026-12-0${day}`, avg_price: 100, sell: 100, buy: 90, volume: 5 })) }];
    const [low] = MarketAnalyticsService.buildAnalytics([base] as any, history as any).items;
    expect(low).toMatchObject({ atl: 95, pctFromAtl: 0, ath: 100 });
    const [high] = MarketAnalyticsService.buildAnalytics([{ ...base, market: { ...base.market, avg_price: 120 } }] as any, history as any).items;
    expect(high).toMatchObject({ atl: 100, ath: 120, pctFromAth: 0 });
  });
  describe('days without a sale', () => {
    const series = (...avg: Array<[number, number]>) => [{
      url_name: base.url_name,
      points: avg.map(([avg_price, sell], day) => ({ date: `2026-12-${String(day + 1).padStart(2, '0')}`, avg_price, sell, buy: 1, volume: 5 })),
    }];
    const analyse = (avg_price: number, history: unknown) =>
      MarketAnalyticsService.buildAnalytics([{ ...base, market: { ...base.market, avg_price } }] as any, history as any).items[0];

    it('does not read an asking price or an empty day as a move', () => {
      const asked = analyse(6, series([6, 6], [7, 7], [6, 6], [6, 6], [6, 6], [6, 6], [0, 20], [0, 0], [0, 120]));
      expect(asked).toMatchObject({ change7d: expect.closeTo(-14.29, 1), ath: 7, atl: 6, spark: [6, 7, 6, 6, 6, 6, 6] });
      expect(analyse(8, series([8, 8], [8, 8], [0, 0])).change24h).toBe(0);
    });

    it('reports no change when the item stopped selling, or last sold long before the window', () => {
      expect(analyse(0, series([10, 10], [5, 5], [0, 5], [0, 5], [0, 5], [0, 5])).change24h).toBeNull();
      expect(analyse(9, series([3, 3], [0, 5], [0, 5], [0, 5], [0, 5], [0, 5])).change24h).toBeNull();
    });

    it('never takes an ask for the all-time high, but counts a lower ask as a new low', () => {
      const history = series([8, 8], [10, 10], [0, 443]);
      expect(MarketAnalyticsService.buildAnalytics([{ ...base, market: { ...base.market, avg_price: 0, sell: 443 } }] as any, history as any).items[0])
        .toMatchObject({ ath: 10, pctFromAth: null, atl: 8 });
      expect(MarketAnalyticsService.buildAnalytics([{ ...base, market: { ...base.market, avg_price: 0, sell: 4 } }] as any, history as any).items[0])
        .toMatchObject({ ath: 10, pctFromAth: null, atl: 4, pctFromAtl: 0 });
    });

    it('falls back to asks for an item nobody bought', () => {
      expect(analyse(0, series([0, 10], [0, 20])).change24h).toBe(100);
    });
  });

  it('preserves pricing and history calculations when metadata is recovered', () => {
    const result = build({ items_in_set: [{ url_name: base.url_name, tags: ['prime'] }] });
    expect(result).toMatchObject({ buy: 90, sell: 100, avg_price: 95, spread: 10, spreadPct: 10, volume: 20, dataDays: 0, change30d: null, spark: [] });
  });
});

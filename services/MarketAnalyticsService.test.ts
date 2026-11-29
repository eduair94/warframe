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
  it('preserves pricing and history calculations when metadata is recovered', () => {
    const result = build({ items_in_set: [{ url_name: base.url_name, tags: ['prime'] }] });
    expect(result).toMatchObject({ buy: 90, sell: 100, avg_price: 95, spread: 10, spreadPct: 10, volume: 20, dataDays: 0, change30d: null, spark: [] });
  });
});

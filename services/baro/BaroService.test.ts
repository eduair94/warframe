import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import history from './history.json';
import { BaroService, type BaroSources } from './BaroService';
import type { BaroStore, MarketItem } from './store';
import type { StoredVideo } from './videos';
import { BARO_CHANNELS } from './videos';
import type { TraderVisit } from './worldState';
import { NAMED_TRADER_URL, WORLD_STATE_URL } from './worldState';

const LAST_BAKED = history.visits[history.visits.length - 1];
const flow = history.items.find((item) => item.slug === 'primed_flow')!;
const ARRIVES = '2027-01-08T14:00:00.000Z';
const LEAVES = '2027-01-10T14:00:00.000Z';
const MINUTE = 60_000;

const at = (iso: string) => ({ $date: { $numberLong: String(Date.parse(iso)) } });
const ware = (path: string, ducats = 350) => ({ ItemType: path.replace('/Lotus/', '/Lotus/StoreItems/'), PrimePrice: ducats, RegularPrice: 100000 });
const worldState = (Manifest?: unknown[]) => ({
  VoidTraders: [{ Activation: at(ARRIVES), Expiry: at(LEAVES), Node: 'PlutoHUB', ...(Manifest ? { Manifest } : {}) }],
});

function memoryStore(market: MarketItem[] = []) {
  const visits = new Map<string, TraderVisit>();
  const videos = new Map<string, StoredVideo>();
  const store = {
    visits: jest.fn(async () => [...visits.values()].map((visit) => structuredClone(visit))),
    saveVisit: jest.fn(async (visit: TraderVisit) => void visits.set(visit.date, structuredClone(visit))),
    videos: async (since: string) => [...videos.values()].filter((video) => video.publishedAt >= since),
    saveVideos: jest.fn(async (found: StoredVideo[]) => found.forEach((video) => videos.set(video.id, video))),
    marketItems: async (slugs: string[]) => market.filter((item) => slugs.includes(item.url_name)),
    histories: jest.fn(async () => []),
  };
  return { store: store as typeof store & BaroStore, visits };
}

function setup(options: { now: string; world?: () => unknown; names?: unknown; market?: MarketItem[]; feed?: string }) {
  let now = Date.parse(options.now);
  const { store, visits } = memoryStore(options.market);
  const json = jest.fn(async (url: string): Promise<any> => {
    if (url === WORLD_STATE_URL) return (options.world ?? (() => worldState()))();
    if (url === NAMED_TRADER_URL) return options.names ?? {};
    throw new Error(url);
  });
  const sources: BaroSources = {
    json,
    text: jest.fn(async () => options.feed ?? '<feed></feed>'),
    catalogue: async () => [
      { url_name: 'part', item_name: 'Part', ducats: 100, market: { avg_price: 10, volume: 100 } },
    ],
  };
  const service = new BaroService(sources, store, () => now);
  return { service, store, visits, json, sources, wait: (ms: number) => (now += ms) };
}

const ranked: MarketItem = {
  url_name: 'primed_flow',
  priceUpdate: '2027-01-08T14:00:00Z',
  market: { rankPrices: { ranks: [{ rank: 0, ask: 55, avg_price: 60, volume: 40 }, { rank: 10, ask: 100, avg_price: 110, volume: 40 }] } },
};

let errors: ReturnType<typeof jest.spyOn>;
beforeEach(() => {
  errors = jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  errors.mockRestore();
});

describe('while he is away', () => {
  it('shows the next visit, the ones expected after it and the wares of the last one', async () => {
    const { service } = setup({ now: '2026-12-30T12:00:00Z' });
    const board = await service.board();
    expect(board).toMatchObject({
      here: false,
      live: true,
      visit: { date: '2027-01-08', startsAt: ARRIVES, endsAt: LEAVES, relay: 'Orcus Relay', planet: 'Pluto' },
      stock: { date: LAST_BAKED, current: false },
    });
    expect(board.expected[0]).toBe('2027-01-22T14:00:00.000Z');
    expect(board.stock.slugs.length).toBeGreaterThan(30);
    expect(board.items).toHaveLength(history.items.length);
  });

  it('asks the game again only after ten minutes, and stores the visit once', async () => {
    const { service, json, store, wait } = setup({ now: '2026-12-30T12:00:00Z' });
    await service.board();
    wait(5 * MINUTE);
    await service.board();
    expect(json).toHaveBeenCalledTimes(1);
    wait(6 * MINUTE);
    await service.board();
    expect(json).toHaveBeenCalledTimes(2);
    expect(store.saveVisit).toHaveBeenCalledTimes(1);
  });
});

describe('when he arrives', () => {
  it('shows his wares within a minute, with their price and the advice', async () => {
    let manifest: unknown[] | undefined;
    const { service, wait, visits } = setup({ now: '2027-01-08T13:59:30Z', world: () => worldState(manifest), market: [ranked] });
    expect((await service.board()).here).toBe(false);
    manifest = [ware(flow.path!)];
    wait(MINUTE);
    const board = await service.board();
    expect(board).toMatchObject({ here: true, stock: { date: '2027-01-08', current: true, slugs: ['primed_flow'], fresh: [] } });
    expect(board.items.find((item) => item.slug === 'primed_flow')).toMatchObject({
      traded: true, ducats: 350, ducatCost: 35, verdict: 'profit', lastSold: '2027-01-08', price: { resale: 60, maxed: 110 },
    });
    expect(visits.get('2027-01-08')!.wares).toHaveLength(1);
  });

  it('keeps the last wares on the page until the new ones are published', async () => {
    const { service } = setup({ now: '2027-01-08T14:00:30Z' });
    expect(await service.board()).toMatchObject({ here: true, stock: { date: LAST_BAKED, current: false } });
  });

  it('asks for the name of a ware nobody knew, and once is enough', async () => {
    const path = '/Lotus/Types/NewThing';
    const { service, json, wait } = setup({
      now: '2027-01-08T15:00:00Z',
      world: () => worldState([ware(path, 50)]),
      names: { inventory: [{ uniqueName: path, item: 'Brand New Thing' }] },
    });
    const board = await service.board();
    expect(board.stock).toMatchObject({ slugs: ['brand_new_thing'], fresh: ['brand_new_thing'] });
    wait(MINUTE);
    await service.board();
    expect(json.mock.calls.filter(([url]) => url === NAMED_TRADER_URL)).toHaveLength(1);
  });

  it('keeps the wares stored if the game empties the list before he goes', async () => {
    let manifest: unknown[] = [ware(flow.path!)];
    const { service, wait, visits } = setup({ now: '2027-01-08T15:00:00Z', world: () => worldState(manifest) });
    await service.board();
    manifest = [];
    wait(MINUTE);
    expect((await service.board()).stock.slugs).toEqual(['primed_flow']);
    expect(visits.get('2027-01-08')!.wares).toHaveLength(1);
  });
});

describe('when he has just left', () => {
  const visit = [ware(flow.path!)];

  it('counts the next date from the stored visit until the game gives it', async () => {
    let world: unknown = worldState(visit);
    const { service, wait } = setup({ now: '2027-01-10T13:59:00Z', world: () => world });
    expect(await service.board()).toMatchObject({ here: true, expected: expect.arrayContaining(['2027-01-22T14:00:00.000Z']) });
    world = {};
    wait(2 * MINUTE);
    const board = await service.board();
    expect(board).toMatchObject({ here: false, visit: null, stock: { date: '2027-01-08', current: false } });
    expect(board.expected[0]).toBe('2027-01-22T14:00:00.000Z');
    wait(20 * 24 * 60 * MINUTE);
    expect((await service.board()).expected[0]).toBe('2027-02-05T14:00:00.000Z');
  });
});

describe('what he sells on every visit', () => {
  it('is not called new the first time that a visit is recorded', async () => {
    const always = history.items.find((item: any) => item.always && item.path)!;
    const { service } = setup({ now: '2027-01-08T15:00:00Z', world: () => worldState([ware(always.path!)]) });
    expect((await service.board()).stock).toMatchObject({ slugs: [always.slug], fresh: [] });
  });
});

describe('readers that come together', () => {
  it('share one request to the game', async () => {
    const { service, json } = setup({ now: '2027-01-08T15:00:00Z' });
    await Promise.all(Array.from({ length: 20 }, () => service.item('primed_flow')));
    expect(json).toHaveBeenCalledTimes(1);
  });

  it('do not wait for a game that is down one after another', async () => {
    const { service, json, wait } = setup({ now: '2027-01-08T15:00:00Z', world: () => { throw new Error('503'); } });
    for (let reader = 0; reader < 5; reader++) expect((await service.board()).live).toBe(false);
    expect(json).toHaveBeenCalledTimes(1);
    wait(MINUTE);
    await service.board();
    expect(json).toHaveBeenCalledTimes(2);
  });
});

describe('when the game does not answer', () => {
  it('shows the stored visit and says it is not live', async () => {
    let down = false;
    const { service, wait } = setup({
      now: '2027-01-08T15:00:00Z',
      world: () => {
        if (down) throw new Error('503');
        return worldState([ware(flow.path!)]);
      },
    });
    await service.board();
    down = true;
    wait(MINUTE);
    expect(await service.board()).toMatchObject({ here: true, live: false, stock: { current: true, slugs: ['primed_flow'] } });
  });

  it('still answers with nothing stored', async () => {
    const { service } = setup({ now: '2027-01-08T15:00:00Z', world: () => { throw new Error('503'); } });
    expect(await service.board()).toMatchObject({ here: false, live: false, visit: null, expected: [], stock: { date: LAST_BAKED } });
  });
});

describe('the videos', () => {
  const feed = `<entry><yt:videoId>6OS3Zef3JaA</yt:videoId><title>Baro is here</title><name>Pupsker</name><published>${LAST_BAKED}T16:00:00+00:00</published></entry>`;

  it('are looked for in every channel, and not again for hours while he is away', async () => {
    const { service, sources, wait } = setup({ now: '2026-12-30T12:00:00Z', feed });
    expect((await service.board()).videos.map((video) => video.id)).toContain('6OS3Zef3JaA');
    wait(60 * MINUTE);
    await service.board();
    expect(sources.text).toHaveBeenCalledTimes(BARO_CHANNELS.length);
  });

  it('do not take the page down when YouTube does not answer', async () => {
    const { service, sources } = setup({ now: '2026-12-30T12:00:00Z' });
    (sources.text as jest.Mock<any>).mockRejectedValue(new Error('429'));
    expect((await service.board()).videos).toEqual([]);
  });
});

describe('one item', () => {
  it('has its visits, the newest first, and others of its kind', async () => {
    const { service } = setup({ now: '2026-12-30T12:00:00Z', market: [ranked] });
    const page = (await service.item('primed_flow'))!;
    expect(page.item).toMatchObject({ name: 'Primed Flow', kind: 'mod', traded: true });
    expect(page.soldOn).toHaveLength(flow.visits.length);
    expect(page.soldOn[0] > page.soldOn[1]).toBe(true);
    expect(page.inStock).toBe(false);
    expect(page.related.every((one) => one.kind === 'mod' && one.slug !== 'primed_flow')).toBe(true);
  });

  it('does not exist when he never sold it', async () => {
    expect(await setup({ now: '2026-12-30T12:00:00Z' }).service.item('serration')).toBeNull();
  });
});

import { describe, expect, it } from '@jest/globals';
import { itemPath, nameFromPath, parseTrader, parseTraderNames, relayOf } from './worldState';

const at = (iso: string) => ({ $date: { $numberLong: String(Date.parse(iso)) } });
const NOW = Date.parse('2027-01-08T15:00:00Z');

const trader = (over: Record<string, unknown> = {}) => ({
  Activation: at('2027-01-08T14:00:00Z'),
  Expiry: at('2027-01-10T14:00:00Z'),
  Node: 'PlutoHUB',
  ...over,
});

describe('the visit in the world state', () => {
  it('reads when, where and what', () => {
    const Manifest = [{ ItemType: '/Lotus/StoreItems/Upgrades/Mods/Warframe/Expert/AvatarPowerMaxModExpert', PrimePrice: 350, RegularPrice: 110000 }];
    expect(parseTrader({ VoidTraders: [trader({ Manifest })] }, NOW)).toEqual({
      date: '2027-01-08',
      startsAt: '2027-01-08T14:00:00.000Z',
      endsAt: '2027-01-10T14:00:00.000Z',
      node: 'PlutoHUB',
      wares: [{ path: '/Lotus/Upgrades/Mods/Warframe/Expert/AvatarPowerMaxModExpert', ducats: 350, credits: 110000 }],
    });
  });

  it('has no wares before he arrives', () => {
    expect(parseTrader({ VoidTraders: [trader()] }, NOW - 86_400_000)?.wares).toEqual([]);
  });

  it('leaves out the trader of TennoCon, visits that are over and answers without traders', () => {
    const tennocon = trader({ Node: 'TennoConHUB2', Activation: at('2027-01-01T14:00:00Z') });
    expect(parseTrader({ VoidTraders: [tennocon, trader()] }, NOW)?.node).toBe('PlutoHUB');
    expect(parseTrader({ VoidTraders: [trader({ Expiry: at('2027-01-08T14:30:00Z') })] }, NOW)).toBeNull();
    expect(parseTrader({}, NOW)).toBeNull();
    expect(parseTrader(null, NOW)).toBeNull();
  });

  it('names the relay and its planet', () => {
    expect(relayOf('PlutoHUB')).toEqual({ relay: 'Orcus Relay', planet: 'Pluto' });
    expect(relayOf('SomewhereHUB')).toEqual({ relay: null, planet: null });
  });
});

describe('names of wares', () => {
  it('come from the copy kept by the community, by the path every list uses', () => {
    const names = parseTraderNames({ inventory: [{ uniqueName: '/Lotus/StoreItems/Types/A', item: 'Thing A' }, { item: 'No path' }] });
    expect([...names]).toEqual([['/lotus/types/a', 'Thing A']]);
    expect(parseTraderNames({}).size).toBe(0);
  });

  it('fall back to the words of the path', () => {
    expect(nameFromPath('/Lotus/Types/PrismaLatronChest')).toBe('Prisma Latron Chest');
    expect(itemPath('/Lotus/StoreItems/Types/A')).toBe('/Lotus/Types/A');
    // Glyphs and colour palettes live in a StoreItems folder of their own.
    const glyph = '/Lotus/Types/StoreItems/AvatarImages/ImageBaroKiteer';
    expect(itemPath(glyph)).toBe(glyph);
    expect(itemPath('/Lotus/StoreItems/Types/StoreItems/AvatarImages/ImageBaroKiteer')).toBe(glyph);
  });
});

/**
 * Reads Baro Ki'Teer out of the game's own world state: when he comes, to which relay, and what he sells while he is
 * there. The game publishes the wares only when he arrives.
 */

export const WORLD_STATE_URL = 'https://api.warframe.com/cdn/worldState.php';
/** The same data with names, kept by the community. Asked only for wares whose name we do not know. */
export const NAMED_TRADER_URL = 'https://api.warframestat.us/pc/voidTrader';

export interface TraderWare {
  path: string;
  ducats: number;
  credits: number;
  name?: string;
}

export interface TraderVisit {
  date: string;
  startsAt: string;
  endsAt: string;
  node: string;
  wares: TraderWare[];
}

const RELAYS: Record<string, [relay: string, planet: string]> = {
  MercuryHUB: ['Larunda Relay', 'Mercury'],
  VenusHUB: ['Vesper Relay', 'Venus'],
  EarthHUB: ['Strata Relay', 'Earth'],
  SaturnHUB: ['Kronia Relay', 'Saturn'],
  EuropaHUB: ['Leonov Relay', 'Europa'],
  ErisHUB: ['Kuiper Relay', 'Eris'],
  PlutoHUB: ['Orcus Relay', 'Pluto'],
};

export function relayOf(node: string): { relay: string | null; planet: string | null } {
  const [relay, planet] = RELAYS[node] ?? [null, null];
  return { relay, planet };
}

/** The shop lists `/Lotus/StoreItems/…`; every other list drops that folder. A glyph's own `/Lotus/Types/StoreItems/` stays. */
export const itemPath = (path: string): string => path.replace(/^\/Lotus\/StoreItems\//, '/Lotus/');

/** "PrismaLatronChest" from a path, as words: better than nothing while an item has no name anywhere. */
export function nameFromPath(path: string): string {
  const last = path.split('/').pop() ?? '';
  return last.replace(/([a-z0-9])([A-Z])/g, '$1 $2').trim();
}

function dateOf(value: any): number {
  const raw = value?.$date?.$numberLong ?? value?.$date ?? value;
  const ms = typeof raw === 'string' && !/^\d+$/.test(raw) ? Date.parse(raw) : Number(raw);
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

/**
 * The visit going on, or the next one. TennoCon opens a second trader in its own relay with everything he ever sold:
 * it says nothing about the usual visits, so only the relays of the star chart count.
 */
export function parseTrader(payload: any, nowMs: number): TraderVisit | null {
  const traders = Array.isArray(payload?.VoidTraders) ? payload.VoidTraders : [];
  const visits = traders
    .map((trader: any) => ({
      start: dateOf(trader?.Activation),
      end: dateOf(trader?.Expiry),
      node: String(trader?.Node ?? ''),
      manifest: Array.isArray(trader?.Manifest) ? trader.Manifest : [],
    }))
    .filter((visit: any) => RELAYS[visit.node] && visit.start && visit.end > nowMs)
    .sort((a: any, b: any) => a.start - b.start);
  const visit = visits[0];
  if (!visit) return null;
  return {
    date: new Date(visit.start).toISOString().slice(0, 10),
    startsAt: new Date(visit.start).toISOString(),
    endsAt: new Date(visit.end).toISOString(),
    node: visit.node,
    wares: visit.manifest
      .filter((ware: any) => typeof ware?.ItemType === 'string')
      .map((ware: any) => ({
        path: itemPath(ware.ItemType),
        ducats: Number(ware.PrimePrice) || 0,
        credits: Number(ware.RegularPrice) || 0,
      })),
  };
}

/** Names of the wares by path, from the community's copy. */
export function parseTraderNames(payload: any): Map<string, string> {
  const names = new Map<string, string>();
  for (const ware of Array.isArray(payload?.inventory) ? payload.inventory : []) {
    if (typeof ware?.uniqueName === 'string' && typeof ware?.item === 'string') {
      names.set(itemPath(ware.uniqueName).toLowerCase(), ware.item);
    }
  }
  return names;
}

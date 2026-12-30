import history from './history.json';
import type { BaroKind } from '../../app/app/utils/baro-types';
import { nameFromPath, type TraderVisit, type TraderWare } from './worldState';

/** One thing Baro has sold, with the day of each visit that brought it, the oldest first. */
export interface SoldItem {
  slug: string;
  name: string;
  kind: BaroKind;
  ducats: number;
  credits: number;
  path?: string;
  image?: string;
  seasonal?: boolean;
  retired?: boolean;
  always?: boolean;
  soldOn: string[];
}

export interface BaroPast {
  items: Map<string, SoldItem>;
  /** Every known visit, the oldest first. */
  visits: string[];
}

const slugOf = (name: string): string =>
  name.toLowerCase().replace(/['’.,()]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

/** The file up to its last visit; what came later is in the database, one record per visit. */
function baked(): { items: SoldItem[]; visits: string[] } {
  const { visits, items } = history as { visits: string[]; items: Array<Omit<SoldItem, 'soldOn'> & { visits: number[] }> };
  return {
    visits,
    items: items.map(({ visits: sold, ...item }) => ({ ...item, soldOn: sold.map((index) => visits[index]) })),
  };
}

export const knownPaths: ReadonlySet<string> = new Set(
  baked().items.flatMap((item) => (item.path ? [item.path.toLowerCase()] : []))
);

/** The past, with the visits recorded since the file was made. A new item enters with what the visit says of it. */
export function pastWith(recorded: TraderVisit[]): BaroPast {
  const base = baked();
  const items = new Map(base.items.map((item) => [item.slug, item]));
  const byPath = new Map(base.items.filter((item) => item.path).map((item) => [item.path!.toLowerCase(), item]));
  const visits = new Set(base.visits);

  const find = (ware: TraderWare): SoldItem => {
    const byItsPath = byPath.get(ware.path.toLowerCase());
    if (byItsPath) return byItsPath;
    const name = ware.name || nameFromPath(ware.path);
    const slug = slugOf(name);
    let item = items.get(slug);
    if (!item) {
      item = { slug, name, kind: kindOfPath(ware.path), ducats: ware.ducats, credits: ware.credits, soldOn: [] };
      items.set(slug, item);
    }
    byPath.set(ware.path.toLowerCase(), item);
    return item;
  };

  for (const visit of [...recorded].sort((a, b) => a.date.localeCompare(b.date))) {
    if (!visit.wares.length) continue;
    visits.add(visit.date);
    for (const ware of visit.wares) {
      const item = find(ware);
      // The newest visit has the cost of today.
      item.ducats = ware.ducats || item.ducats;
      item.credits = ware.credits || item.credits;
      if (!item.soldOn.includes(visit.date)) item.soldOn = [...item.soldOn, visit.date].sort();
    }
  }
  return { items, visits: [...visits].sort() };
}

/** What he sells right now; nothing while he is away. */
export function slugsOnSale(recorded: TraderVisit[], nowMs: number): string[] {
  const visit = recorded.find((one) => Date.parse(one.startsAt) <= nowMs && nowMs < Date.parse(one.endsAt));
  if (!visit?.wares.length) return [];
  return [...pastWith([visit]).items.values()].filter((item) => item.soldOn.includes(visit.date)).map((item) => item.slug);
}

function kindOfPath(path: string): BaroKind {
  if (/\/Upgrades\/Mods\//i.test(path)) return 'mod';
  if (/\/Projections\//i.test(path)) return 'relic';
  if (/\/Weapons\//i.test(path) && !/Skin/i.test(path)) return 'weapon';
  if (/\/Skins\/|Skin|Palette|Color/i.test(path)) return 'cosmetic';
  if (/ShipDecos|AvatarImages|SongItems|Photobooth/i.test(path)) return 'decoration';
  return 'other';
}

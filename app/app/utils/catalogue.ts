/**
 * Compact wire format for the item catalogue.
 *
 * WHY THIS EXISTS
 * The catalogue is ~3 800 items and the API returns it as an array of nested
 * objects — about 1.9 MB of JSON, of which roughly two thirds is the same
 * twenty key names repeated 3 800 times. app.vue fetches it during SSR, so
 * Nuxt serialised all of it into `__NUXT_DATA__`: every HTML document the site
 * served was 2.3 MB, and the browser had to download, parse and revive it
 * before the page could become interactive. Lighthouse measured LCP at 10 s and
 * ~2 s of blocking time on that alone.
 *
 * Packing it into positional tuples with a tag dictionary removes every
 * repeated key and cuts the payload by ~65 % (1.9 MB -> 0.65 MB) with NO loss
 * of precision: numbers are copied verbatim, not rounded. Timestamps travel as
 * epoch milliseconds and are revived as ISO strings, and the constant
 * `items/images/en/thumbs/…128x128.png` wrapper around every thumbnail path is
 * stored as a two-bit flag instead of 35 repeated characters.
 *
 * Both SSR and the client call `unpackCatalogue()` on the same packed data, so
 * the hydrated store is identical to the rendered one — no hydration mismatch,
 * and no second network request.
 *
 * ONLY the fields the app reads are carried (see LAST_COMPLETED_FIELDS). If a
 * page starts needing another `last_completed` field, add it to that list —
 * otherwise it will be `undefined` after unpacking even though the API sends it.
 */
import type { WarframeItem } from '~/stores/items'
import type { CatalogueFreshness } from '~/utils/market-freshness'

/** Constant wrapper around every warframe.market thumbnail path. */
const THUMB_PREFIX = 'items/images/en/thumbs/'
const THUMB_SUFFIX = '.128x128.png'
const THUMB_HAS_PREFIX = 1
const THUMB_HAS_SUFFIX = 2

/**
 * `last_completed` keys carried over the wire, in tuple order.
 *
 * The API also sends wa_price, donch_top, donch_bot, id, mod_rank, subtype,
 * cyan_stars and amber_stars — none of which any page reads, and which together
 * cost ~130 KB per document.
 */
const LAST_COMPLETED_FIELDS = [
  'datetime',
  'volume',
  'min_price',
  'max_price',
  'open_price',
  'closed_price',
  'avg_price',
  'median',
  'moving_avg',
] as const

type PackedLastCompleted = Array<number | null> | 0
type PackedRow = [
  string, // 0  item_name
  string, // 1  url_name
  string, // 2  thumb (wrapper stripped, see flags)
  number, // 3  thumb flags
  number[], // 4  tag ids into `tags`
  0 | 1, // 5  set
  -1 | 0 | 1, // 6  vaulted (-1 = absent)
  number | null, // 7  ducats (null = absent)
  number, // 8  priceUpdate, epoch ms
  number, // 9  market.buy
  number, // 10 market.sell
  number, // 11 market.diff
  number, // 12 market.buyAvg
  number, // 13 market.sellAvg
  number, // 14 market.volume
  number, // 15 market.avg_price
  PackedLastCompleted, // 16
  number?, // 17 maxRank (v2, omitted for unranked items)
]

/** What a page that ships only its first rows says about the catalogue it left out. */
export interface CatalogueSummary {
  total: number
  freshness: CatalogueFreshness
}

export interface PackedCatalogue {
  /** Set when `rows` is only what the page opens with (see opensWithFirstRows). */
  summary?: CatalogueSummary
  /** Format version — bump if the tuple layout ever changes. */
  v: 1 | 2
  /** Tag dictionary; rows reference tags by index. */
  tags: string[]
  rows: PackedRow[]
}

export function packCatalogue(items: WarframeItem[]): PackedCatalogue {
  const tags: string[] = []
  const tagIds = new Map<string, number>()
  const tagId = (tag: string): number => {
    let id = tagIds.get(tag)
    if (id === undefined) {
      id = tags.push(tag) - 1
      tagIds.set(tag, id)
    }
    return id
  }

  const rows = items.map((item): PackedRow => {
    const market = (item.market ?? {}) as Record<string, any>
    const last = market.last_completed as Record<string, any> | undefined

    let thumb = (item.thumb as string) ?? ''
    let thumbFlags = 0
    if (thumb.startsWith(THUMB_PREFIX)) {
      thumb = thumb.slice(THUMB_PREFIX.length)
      thumbFlags |= THUMB_HAS_PREFIX
    }
    if (thumb.endsWith(THUMB_SUFFIX)) {
      thumb = thumb.slice(0, -THUMB_SUFFIX.length)
      thumbFlags |= THUMB_HAS_SUFFIX
    }

    const row: PackedRow = [
      item.item_name,
      (item.url_name as string) ?? '',
      thumb,
      thumbFlags,
      (item.tags ?? []).map(tagId),
      item.set ? 1 : 0,
      item.vaulted === undefined ? -1 : item.vaulted ? 1 : 0,
      (item.ducats as number | undefined) ?? null,
      toEpoch(item.priceUpdate as string | undefined),
      market.buy,
      market.sell,
      market.diff,
      market.buyAvg,
      market.sellAvg,
      market.volume,
      market.avg_price,
      last
        ? LAST_COMPLETED_FIELDS.map((field) =>
            field === 'datetime' ? toEpoch(last.datetime) : (last[field] ?? null)
          )
        : 0,
    ]
    // Keep v1 positions intact and avoid a placeholder on every unranked row.
    if (typeof item.maxRank === 'number') row.push(item.maxRank)
    return row
  })

  return { v: 2, tags, rows }
}

export function unpackCatalogue(packed: PackedCatalogue | null | undefined): WarframeItem[] {
  if (!packed?.rows) return []
  const { tags } = packed

  return packed.rows.map((row) => {
    const [
      itemName, urlName, thumb, thumbFlags, tagIds, set, vaulted, ducats,
      priceUpdate, buy, sell, diff, buyAvg, sellAvg, volume, avgPrice, last, maxRank,
    ] = row

    const market: Record<string, unknown> = {
      buy, sell, diff, buyAvg, sellAvg, volume, avg_price: avgPrice,
    }
    if (last !== 0) {
      const lastCompleted: Record<string, unknown> = {}
      LAST_COMPLETED_FIELDS.forEach((field, i) => {
        const value = last[i]
        if (field === 'datetime') lastCompleted.datetime = fromEpoch(value)
        else if (value !== null) lastCompleted[field] = value
      })
      market.last_completed = lastCompleted
    }

    const item: WarframeItem = {
      item_name: itemName,
      url_name: urlName,
      thumb:
        (thumbFlags & THUMB_HAS_PREFIX ? THUMB_PREFIX : '') +
        thumb +
        (thumbFlags & THUMB_HAS_SUFFIX ? THUMB_SUFFIX : ''),
      tags: tagIds.map((id) => tags[id]!),
      set: set === 1,
      priceUpdate: fromEpoch(priceUpdate),
      market,
    }
    // Absent (not false / not zero) for most items — reproduce that exactly, so
    // `'vaulted' in item` and `item.ducats === undefined` behave as before.
    if (vaulted !== -1) item.vaulted = vaulted === 1
    if (ducats !== null) item.ducats = ducats
    if (maxRank !== undefined) item.maxRank = maxRank

    return item
  })
}

/**
 * Route names (locale suffix stripped) that render NO market data.
 *
 * The catalogue is fetched once in app.vue and, packed, still adds ~250 KB to
 * the page payload plus the cost of reviving ~3 800 items during hydration.
 * Roughly half the site — the written guides, the FAQ, the creators list, the
 * community-tools directory, the circuit rotation, the account and text pages —
 * never touches the items store, so that whole cost is pure waste there.
 *
 * This is an OPT-OUT list on purpose: a route that isn't listed keeps the
 * catalogue, so a new page that needs it works without anyone remembering to
 * register it. The cost of being wrong is only that a listed page renders
 * empty, which is why every entry here was checked against the store, the
 * thumb/drop composables and the components that use them.
 */
const CATALOGUE_FREE_ROUTES = new Set([
  'faq',
  'creators',
  'circuit',
  // Its own answer brings the price and the picture of everything Baro sells.
  'baro',
  'baro-item',
  // Hub and detail: /missions and /mission/:slug already carry each reward's
  // price and current thumbnail. The drops dialog asks for the catalogue itself.
  'mission-slug',
  'tools',
  'tools-best',
  'tools-slug',
  'account',
  'ad-free',
  'assistant',
  'developers',
  'privacy',
  'terms',
])

/** True for `/guides`, `/guides/anything`, and their localized variants. */
const CATALOGUE_FREE_PREFIXES = ['guides']

/**
 * One file serves the picker (/set) and the page of an item (/set/ash_prime_set). The second brings its own prices
 * and pictures, and only its search box reads the catalogue: it asks for it when somebody uses it. Crawlers read
 * these pages all day; with the catalogue inside, they kept the server busy and everybody else waited.
 */
const ITEM_PAGES: Record<string, string> = { 'set-set': 'set', 'relic-relic': 'relic' }

/** Routes that print item names, with or without the catalogue, so need their dictionary. */
const ITEM_NAME_ROUTES = new Set(['mission-slug', 'baro', 'baro-item', ...Object.keys(ITEM_PAGES)])

/**
 * Where the catalogue is read from. Bump the key when the row shape changes: Cloudflare may keep the previous answer
 * across a deploy, and new UI must not hydrate against an old shape (the rank expander needs `maxRank`).
 */
export const catalogueAddress = (base: string): string => `${base}${base.includes('?') ? '&' : '?'}schema=rank-prices-v1`

/** @nuxtjs/i18n suffixes every route name with `___<locale>`. */
const baseRouteName = (routeName: string): string => routeName.split('___')[0] ?? ''

/** True when a route shows localized item names, with or without the catalogue. */
export function routeNeedsItemNames(routeName: unknown): boolean {
  if (routeNeedsCatalogue(routeName)) return true
  return ITEM_NAME_ROUTES.has(baseRouteName(String(routeName)))
}

/** The home without a search: it opens with 50 rows, and the browser brings the rest once the page is up. */
export function opensWithFirstRows(routeName: unknown, query: Record<string, unknown> = {}): boolean {
  return baseRouteName(String(routeName)) === 'index' && !query.q
}

/**
 * Pages that bring their own rows and read the catalogue for one thing only: how fresh the prices are. The server
 * says that much, and the browser brings the catalogue for the dialogs once the page is up. Inside the document it
 * was 250 of the 284 KB of /comparison, all of them ahead of the first paint on a slow line.
 */
const OWN_ROWS_ROUTES = new Set([
  'comparison',
  'forma-relics',
  'movers',
  'relic-farming',
  'relics-value',
  'riven-value',
  'timing',
  'vault-spikes',
  'vaulted-worth',
  'volatility',
])

export function opensWithOwnRows(routeName: unknown): boolean {
  return OWN_ROWS_ROUTES.has(baseRouteName(String(routeName)))
}

export function routeNeedsCatalogue(routeName: unknown, params: Record<string, unknown> = {}): boolean {
  if (typeof routeName !== 'string') return true
  const base = baseRouteName(routeName)
  if (CATALOGUE_FREE_ROUTES.has(base)) return false
  if (Object.hasOwn(ITEM_PAGES, base) && params[ITEM_PAGES[base]!]) return false
  return !CATALOGUE_FREE_PREFIXES.some((p) => base === p || base.startsWith(`${p}-`))
}

function toEpoch(value: string | undefined): number {
  if (!value) return 0
  const ms = Date.parse(value)
  return Number.isNaN(ms) ? 0 : ms
}

function fromEpoch(ms: number | null): string | undefined {
  return ms ? new Date(ms).toISOString() : undefined
}

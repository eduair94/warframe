/**
 * Packs the rows of `/market_analytics` for the page payload.
 *
 * The answer holds 4 000 rows of 23 named fields with prices like 57.14285714285714. Serialized as it comes,
 * it made /timing and its neighbours a 4 MB document (0.9 MB on the wire) that a phone parses before it can
 * answer a tap. Here each page keeps the fields it reads, as positional rows, tags by number, four decimals
 * (two would round twice: 26.495 -> 26.5 -> 27, one platinum more than the next page says).
 */
export interface AnalyticsItem {
  url_name: string
  item_name: string
  thumb: string
  tags: string[]
  vaulted: boolean | null
  sell: number
  volume: number
  avg_price: number
  dataDays: number
  change24h: number | null
  change7d: number | null
  change30d: number | null
  volatility: number | null
  trend: string | null
  atl: number | null
  ath: number | null
  pctFromAtl: number | null
  pctFromAth: number | null
  spark: number[]
}
export type AnalyticsField = keyof AnalyticsItem

const PRICED = ['url_name', 'item_name', 'thumb', 'tags', 'vaulted', 'sell', 'avg_price', 'spark', 'volume', 'dataDays'] as const

/** The fields of the pages that list most of the market. Their rows stay out of the document (useLateMarketAnalytics). */
export const MARKET_ROWS = {
  movers: [...PRICED, 'change24h', 'change7d', 'change30d', 'trend'],
  timing: [...PRICED, 'change7d', 'trend', 'atl', 'ath', 'pctFromAtl', 'pctFromAth'],
  volatility: [...PRICED, 'change7d', 'volatility', 'trend']
} as const satisfies Record<string, readonly AnalyticsField[]>

export interface AnalyticsMeta { count: number; maxHistoryDays: number }
export interface PackedAnalytics {
  meta: AnalyticsMeta
  fields: AnalyticsField[]
  tags: string[]
  rows: unknown[][]
}

const compact = (value: unknown) => typeof value === 'number' ? Math.round(value * 1e4) / 1e4 : value ?? null

export function packAnalytics(
  answer: { meta?: Partial<AnalyticsMeta>; items?: AnalyticsItem[] } | null,
  fields: AnalyticsField[],
  keep: (item: AnalyticsItem) => boolean = () => true
): PackedAnalytics {
  const tagIds = new Map<string, number>()
  const tagId = (tag: string) => {
    if (!tagIds.has(tag)) tagIds.set(tag, tagIds.size)
    return tagIds.get(tag)!
  }
  const rows = (answer?.items ?? []).filter(keep).map((item) => fields.map((field) =>
    field === 'tags' ? (item.tags ?? []).map(tagId) : compact(item[field])))
  return {
    meta: { count: answer?.meta?.count ?? 0, maxHistoryDays: answer?.meta?.maxHistoryDays ?? 0 },
    fields, tags: [...tagIds.keys()], rows
  }
}

export function unpackAnalytics<F extends AnalyticsField>(packed: PackedAnalytics | null | undefined): Pick<AnalyticsItem, F>[] {
  if (!packed) return []
  return packed.rows.map((row) => Object.fromEntries(packed.fields.map((field, i) =>
    [field, field === 'tags' ? (row[i] as number[]).map((id) => packed.tags[id]) : row[i]])) as Pick<AnalyticsItem, F>)
}

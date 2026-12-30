import type { BaroBoard, BaroItem, BaroNow, BaroVideo } from './baro-types'
import { intlTag } from './relative-time.ts'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

export interface BaroMoment {
  here: boolean
  /** When he leaves if he is here; when he arrives if he is not. Null: nobody knows the date. */
  at: number | null
  relay: string | null
  planet: string | null
  startsAt: number | null
  endsAt: number | null
}

/** Where he is at `nowMs`. The answer of the API may be some minutes old, or the page may have stayed open for days. */
export function baroMoment(now: Pick<BaroNow, 'visit' | 'expected'>, nowMs: number): BaroMoment {
  const { visit } = now
  if (visit && nowMs < Date.parse(visit.endsAt)) {
    const startsAt = Date.parse(visit.startsAt)
    const endsAt = Date.parse(visit.endsAt)
    const here = nowMs >= startsAt
    return { here, at: here ? endsAt : startsAt, relay: visit.relay, planet: visit.planet, startsAt, endsAt }
  }
  const next = now.expected.map((date) => Date.parse(date)).find((date) => date > nowMs) ?? null
  return { here: false, at: next, relay: null, planet: null, startsAt: next, endsAt: next && next + 2 * DAY }
}

export function countdownParts(ms: number): { d: number; h: number; m: number; s: number } {
  const left = Math.max(0, ms)
  return {
    d: Math.floor(left / DAY),
    h: Math.floor((left % DAY) / HOUR),
    m: Math.floor((left % HOUR) / MINUTE),
    s: Math.floor((left % MINUTE) / 1000),
  }
}

/** How long the page waits before it asks again: his wares change when he comes, hardly ever otherwise. */
export function pollEvery(moment: BaroMoment, nowMs: number): number {
  const near = moment.here || (moment.at !== null && moment.at - nowMs < 30 * MINUTE)
  return near ? MINUTE : 10 * MINUTE
}

type DateStyle = 'day' | 'date' | 'time'
const DATE_STYLES: Record<DateStyle, Intl.DateTimeFormatOptions> = {
  day: { day: 'numeric', month: 'short' },
  date: { day: 'numeric', month: 'short', year: 'numeric' },
  time: { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' },
}

export function baroDate(value: string | number, locale: string, style: DateStyle = 'date', timeZone: string | undefined = 'UTC'): string {
  // Morning and afternoon are not written the same by every version of the language data ("오후", "PM"): the text of the
  // server and the browser would differ. Only English keeps its own clock.
  const clock = style === 'time' && locale !== 'en' ? { hourCycle: 'h23' as const } : {}
  return new Intl.DateTimeFormat(intlTag(locale), { ...DATE_STYLES[style], ...clock, timeZone }).format(new Date(value))
}

/** "63 days", with the plural of the language. */
export const daysText = (days: number, locale: string): string =>
  new Intl.NumberFormat(intlTag(locale), { style: 'unit', unit: 'day', unitDisplay: 'long' }).format(days)

export const percentText = (fraction: number, locale: string): string =>
  new Intl.NumberFormat(intlTag(locale), { style: 'percent' }).format(fraction)

/** Platinum left after paying its ducats; null when one of the two is not known. */
export const marginOf = (item: BaroItem): number | null =>
  item.price && item.ducatCost ? item.price.resale - item.ducatCost : null

/** What another player asks today, or was paid lately when nobody sells one now. */
export const playerPrice = (item: BaroItem): number | null =>
  item.price ? (item.price.ask ? Math.min(item.price.ask, item.price.resale) : item.price.resale) : null

export const stockOf = (board: Pick<BaroBoard, 'items' | 'stock'>): BaroItem[] => {
  const slugs = new Set(board.stock.slugs)
  return board.items.filter((item) => slugs.has(item.slug))
}

/** The best to buy and sell again: what sells every day first, then by what is left. */
export function bestToResell(items: BaroItem[], count: number): BaroItem[] {
  return items
    .filter((item) => item.verdict === 'profit')
    .sort((a, b) => (marginOf(b) ?? 0) - (marginOf(a) ?? 0))
    .slice(0, count)
}

/** Those that have been away the longest for how often they come. */
export function mostOverdue(items: BaroItem[], count: number): BaroItem[] {
  return items
    .filter((item) => item.traded && item.lateness !== null && !item.seasonal && !item.retired && !item.always)
    .sort((a, b) => b.lateness! - a.lateness!)
    .slice(0, count)
}

export type BaroSort = 'advice' | 'ducats' | 'price' | 'name'

const ORDER_OF_ADVICE = { profit: 0, slow: 1, even: 2, market: 3, unpriced: 4, collect: 5 }

export function sortItems(items: BaroItem[], sort: BaroSort): BaroItem[] {
  const by: Record<BaroSort, (a: BaroItem, b: BaroItem) => number> = {
    advice: (a, b) => ORDER_OF_ADVICE[a.verdict] - ORDER_OF_ADVICE[b.verdict] || (marginOf(b) ?? -1e6) - (marginOf(a) ?? -1e6),
    ducats: (a, b) => a.ducats - b.ducats,
    price: (a, b) => (b.price?.resale ?? -1) - (a.price?.resale ?? -1),
    name: () => 0,
  }
  return [...items].sort((a, b) => by[sort](a, b) || a.name.localeCompare(b.name))
}

/** Words in any order, in the language of the page or in English. */
export function matchesItem(item: BaroItem, query: string, localName: string): boolean {
  const text = `${item.name} ${localName}`.toLowerCase()
  return query.toLowerCase().split(/\s+/).every((word) => text.includes(word))
}

/**
 * The videos to show, the language of the reader first. Guides in a language the reader did not choose are left out,
 * except the English ones, which are the most complete.
 */
export function pickVideos(videos: BaroVideo[], locale: string, count: number): BaroVideo[] {
  const rank = (video: BaroVideo) => (video.language === locale ? 0 : video.language === 'en' ? 1 : 2)
  return videos
    .filter((video) => rank(video) < 2)
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, count)
}

/** The board as the first page needs it: the skins and statues of other visits only matter to who searches for them. */
export function firstBoard(board: BaroBoard): BaroBoard {
  const slugs = new Set(board.stock.slugs)
  return { ...board, items: board.items.filter((item) => item.traded || slugs.has(item.slug)) }
}

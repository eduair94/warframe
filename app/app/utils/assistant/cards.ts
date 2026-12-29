import { sitePath } from './site'

/**
 * What is drawn below an answer. It comes from the JSON the tools returned, never from what the model
 * wrote: the price on a card is always the one of the record.
 */
export interface ResultCard {
  /** Path inside the site, without a language. */
  url: string
  title: string
  /** Platinum. */
  price?: number
  /** The median asking price of a riven: an ask, not a price. */
  ask?: number
  /** Platinum one opened relic gives on average. */
  ev?: number
  /** Platinum of the drops of one run of a mission. */
  run?: number
  /** Units traded in 48 hours. */
  volume?: number
  /** When the record was updated. ISO. */
  date?: string
}

export interface DayPoint { date: string, value: number }

export type ChatBlock
  = | { kind: 'cards', cards: ResultCard[] }
  /** The price of one item, a point per day. */
    | { kind: 'series', name: string, points: DayPoint[] }

export interface ToolOutput { name: string, text: string }

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)
const words = (value: unknown) => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''
const cut = (text: string, max: number) => text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text
/** 0 is "nobody sells", not "free". */
const positive = (...values: unknown[]) => values.find((one): one is number => typeof one === 'number' && one > 0)

/** The record as a card, or nothing when it has no page on the site. */
function cardOf(item: Json, sites: string[]): ResultCard | undefined {
  const link = words(item.pageUrl)
  const url = /^https?:/.test(link) ? sitePath(link, sites) : ''
  const title = words(item.name) || words(item.title)
  if (!url || !title) return undefined
  const value = item.expectedValue
  const ask = isObject(item.askPrice) ? item.askPrice.median : undefined
  const facts = {
    price: positive(item.price, item.setPrice, item.relicPrice),
    ask: positive(ask),
    ev: isObject(value) ? positive(value.intact, value.radiant) : positive(value, item.ev),
    run: positive(item.platinumPerRun),
    volume: positive(item.volume48h, item.maxedVolume48h, item.volume),
    date: /^\d{4}-\d{2}-\d{2}/.test(words(item.updatedAt)) ? words(item.updatedAt) : undefined,
  }
  return { url, title: cut(title, 140), ...Object.fromEntries(Object.entries(facts).filter(([, fact]) => fact !== undefined)) }
}

/** `/endo` and `/foundry` are the page of many records, `/set/<slug>` and `/?q=<name>` of one. */
const keyOf = ({ url, title }: ResultCard) => /^\/[^/?]*$/.test(url) ? `${url} ${title}` : url

function collect(value: unknown, sites: string[], found: Map<string, ResultCard>, depth = 0) {
  if (depth > 6 || found.size >= 400) return
  if (Array.isArray(value)) return value.forEach(item => collect(item, sites, found, depth + 1))
  if (!isObject(value)) return
  const card = cardOf(value, sites)
  // Of two readings of the same record, the one that brings more stays.
  if (card && Object.keys(card).length > Object.keys(found.get(keyOf(card)) ?? {}).length) found.set(keyOf(card), card)
  for (const item of Object.values(value)) if (typeof item === 'object') collect(item, sites, found, depth + 1)
}

/** What the chart may call an average price. An asking price is something else. */
const DAY_VALUES = ['median', 'average', 'avg_price']

/** One price per day, when the answer brings it. */
function seriesOf(value: unknown): { name: string, points: DayPoint[] } | undefined {
  if (!isObject(value) || !Array.isArray(value.points)) return undefined
  const name = words(value.name)
  const rows = value.points.filter(isObject)
  const field = DAY_VALUES.find(one => rows.some(row => positive(row[one])))
  if (!name || !field) return undefined
  const points = rows.flatMap((row) => {
    const price = positive(row[field])
    const date = /^\d{4}-\d{2}-\d{2}/.exec(words(row.date))?.[0]
    return price && date ? [{ date, value: price }] : []
  }).sort((a, b) => a.date.localeCompare(b.date))
  return points.length < 3 ? undefined : { name, points }
}

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export const MAX_CARDS = 6
/** Two items side by side is a comparison. More charts bury the answer. */
export const MAX_SERIES = 2

/**
 * The cards of an answer: the records the answer names, by their link or by their title. A search brings
 * twenty records and the answer uses three. Showing the other seventeen confuses.
 */
export function blocksFor(outputs: ToolOutput[], answer: string, sites: string[]): ChatBlock[] {
  const found = new Map<string, ResultCard>()
  const series = new Map<string, NonNullable<ReturnType<typeof seriesOf>>>()
  for (const { text } of outputs) {
    let value: unknown
    try {
      value = JSON.parse(text)
    }
    catch { continue }
    collect(value, sites, found)
    const own = seriesOf(value)
    if (own) series.set(own.name, own)
  }

  const said = plain(answer)
  // `/set/ash` is inside `/set/ash_prime`. A shared page says nothing about which of its records it is.
  const linked = (card: ResultCard) => keyOf(card) === card.url && new RegExp(`${literal(plain(card.url))}(?![\\w%-])`).test(said)
  // The longest title first, and what it matched is gone: "Ash Prime Set" does not also name "Ash Prime".
  let rest = said
  const named = new Set([...found.values()].sort((a, b) => b.title.length - a.title.length).filter((card) => {
    const title = plain(card.title)
    if (title.length < 5) return linked(card)
    const left = rest.replace(new RegExp(`(?<![\\p{L}\\p{N}])${literal(title)}(?![\\p{L}\\p{N}])`, 'gu'), ' | ')
    const isNamed = left !== rest
    rest = left
    return isNamed || linked(card)
  }))
  const cards = (named.size ? [...found.values()].filter(card => named.has(card)) : found.size === 1 ? [...found.values()] : []).slice(0, MAX_CARDS)
  return [
    ...(series.size <= MAX_SERIES ? [...series.values()].map(one => ({ kind: 'series' as const, ...one })) : []),
    ...(cards.length ? [{ kind: 'cards' as const, cards }] : []),
  ]
}

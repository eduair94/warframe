import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { MARKET_ROWS, packAnalytics, unpackAnalytics } from '../app/utils/analytics-rows.ts'

const ALL = ['url_name', 'item_name', 'thumb', 'tags', 'vaulted', 'sell', 'volume', 'avg_price', 'dataDays', 'change24h', 'change7d',
  'change30d', 'volatility', 'trend', 'atl', 'ath', 'pctFromAtl', 'pctFromAth', 'spark']
const item = (over = {}) => ({
  url_name: 'ash_prime_set', item_name: 'Ash Prime Set', thumb: 'a.png', tags: ['set', 'prime'], vaulted: true, sell: 90, volume: 12,
  avg_price: 85.333333333, dataDays: 141, change24h: null, change7d: -9.91596638655462, change30d: 0, volatility: 4.663619068750606,
  trend: 'down', atl: 25.725, ath: 133.5, pctFromAtl: 4.178814382896013, pctFromAth: -20, spark: [29, 28, 27], ...over
})

test('a packed row comes back with its values, four decimals, and nothing the page did not ask for', () => {
  const packed = JSON.parse(JSON.stringify(packAnalytics({ meta: { count: 1, maxHistoryDays: 141 }, items: [item()] }, ALL)))
  assert.deepEqual(unpackAnalytics(packed), [item({ avg_price: 85.3333, change7d: -9.916, volatility: 4.6636, pctFromAtl: 4.1788 })])
  assert.deepEqual(packed.meta, { count: 1, maxHistoryDays: 141 })
  assert.deepEqual(unpackAnalytics(packAnalytics({ items: [item()] }, ['url_name', 'sell'])), [{ url_name: 'ash_prime_set', sell: 90 }])
})

test('missing values, no answer and the filter', () => {
  const rows = unpackAnalytics(packAnalytics({ items: [item({ tags: undefined, sell: undefined }), item({ vaulted: null })] }, ALL, (i) => i.vaulted === true))
  assert.equal(rows.length, 1)
  assert.deepEqual([rows[0].tags, rows[0].sell, rows[0].change24h], [[], null, null])
  assert.deepEqual(unpackAnalytics(packAnalytics(null, ALL)), [])
  assert.deepEqual(unpackAnalytics(null), [])
})

for (const page of ['movers', 'timing', 'vault-spikes', 'volatility', 'vaulted-worth']) test(`${page}: asks for every field it reads`, () => {
  const source = readFileSync(new URL(`../app/pages/${page}.vue`, import.meta.url), 'utf8')
  // The list of a page that ships its rows after the document is in MARKET_ROWS.
  const late = source.match(/useLateMarketAnalytics\('([^']+)'\)/)?.[1]
  const list = late ? MARKET_ROWS[late] : source.match(/useMarketAnalytics\('[^']+', \[([^\]]+)\]/)[1].match(/\w+/g)
  const rest = source.replace(/useMarketAnalytics\([^\]]+\]/, '')
  // A field is read as `row.field`, or by name when the page picks the period (`row[changeKey]`).
  const read = ALL.filter((field) => new RegExp(`\\b(?:row|r|a|b|topDeal)\\??\\.${field}\\b|'${field}'`).test(rest))
  assert.deepEqual(read.filter((field) => !list.includes(field)), [], 'read but not asked for')
  assert.ok(read.length > 6)
  assert.doesNotMatch(source, /market_analytics`/, 'the shared loader is the only one: it revalidates the browser cache')
})

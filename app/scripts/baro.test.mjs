import assert from 'node:assert/strict'
import { test } from 'node:test'
import history from '../../services/baro/history.json' with { type: 'json' }
import messages from '../i18n/messages/baro.ts'
import { BARO_GUIDES, BARO_PICKS } from '../app/data/baro.ts'
import {
  baroDate, baroMoment, bestToResell, countdownParts, daysText, firstBoard, marginOf, matchesItem, mostOverdue,
  pickVideos, playerPrice, pollEvery, sortItems, stockOf,
} from '../app/utils/baro.ts'
import { baroSitemapUrls } from '../server/utils/sitemap.ts'

const HOUR = 3_600_000
const start = Date.parse('2027-01-08T14:00:00.000Z')
const visit = {
  date: '2027-01-08', startsAt: '2027-01-08T14:00:00.000Z', endsAt: '2027-01-10T14:00:00.000Z', relay: 'Orcus Relay', planet: 'Pluto',
}
const now = { visit, expected: ['2027-01-22T14:00:00.000Z', '2027-02-05T14:00:00.000Z'] }

const item = (slug, over = {}) => ({
  slug, name: slug, kind: 'mod', image: null, ducats: 300, credits: 1, timesSold: 5, lastSold: '2026-12-11', usualGapDays: 60,
  lateness: 1, seasonal: false, retired: false, always: false, traded: true, ducatCost: 30, verdict: 'profit',
  price: { resale: 50, ask: 40, basis: 'sales', volume: 20, maxed: 100, updatedAt: null }, ...over,
})

test('the page knows by itself when he arrives and when he leaves', () => {
  assert.deepEqual(baroMoment(now, start - HOUR), {
    here: false, at: start, relay: 'Orcus Relay', planet: 'Pluto', startsAt: start, endsAt: start + 48 * HOUR,
  })
  assert.equal(baroMoment(now, start).here, true)
  assert.equal(baroMoment(now, start).at, start + 48 * HOUR)
  const after = baroMoment(now, start + 48 * HOUR)
  assert.deepEqual([after.here, after.at, after.relay], [false, Date.parse(now.expected[0]), null])
  assert.equal(baroMoment({ visit: null, expected: [] }, start).at, null)
})

test('it asks every minute while he is here or about to come, and rarely otherwise', () => {
  assert.equal(pollEvery(baroMoment(now, start + HOUR), start + HOUR), 60_000)
  assert.equal(pollEvery(baroMoment(now, start - HOUR / 4), start - HOUR / 4), 60_000)
  assert.equal(pollEvery(baroMoment(now, start - 5 * HOUR), start - 5 * HOUR), 600_000)
})

test('the countdown never goes below zero', () => {
  assert.deepEqual(countdownParts(26 * HOUR + 61_000), { d: 1, h: 2, m: 1, s: 1 })
  assert.deepEqual(countdownParts(-5), { d: 0, h: 0, m: 0, s: 0 })
})

test('dates and plurals follow the language', () => {
  assert.equal(baroDate('2026-12-25', 'en'), 'Dec 25, 2026')
  assert.match(baroDate(visit.startsAt, 'es', 'time'), /viernes.*8 de enero.*14:00/)
  assert.equal(daysText(63, 'ru'), '63 дня')
  assert.equal(daysText(65, 'ru'), '65 дней')
})

test('the price of a player is the cheaper of the offer and the sales', () => {
  assert.equal(playerPrice(item('a')), 40)
  assert.equal(playerPrice(item('a', { price: { resale: 50, ask: 0 } })), 50)
  assert.equal(playerPrice(item('a', { price: null })), null)
  assert.equal(marginOf(item('a')), 20)
  assert.equal(marginOf(item('a', { ducatCost: null })), null)
})

test('the lists keep only what they promise', () => {
  const items = [
    item('small', { ducatCost: 45 }), item('big'), item('slow', { verdict: 'slow' }), item('skin', { traded: false, verdict: 'collect', price: null }),
    item('late', { lateness: 3, verdict: 'even' }), item('gone', { lateness: 9, retired: true, verdict: 'even' }), item('new', { lateness: null, verdict: 'even' }),
  ]
  assert.deepEqual(bestToResell(items, 5).map((one) => one.slug), ['big', 'small'])
  assert.equal(mostOverdue(items, 5)[0].slug, 'late')
  assert.ok(!mostOverdue(items, 9).some((one) => ['gone', 'new', 'skin'].includes(one.slug)))
  assert.deepEqual(sortItems(items, 'advice').map((one) => one.verdict), ['profit', 'profit', 'slow', 'even', 'even', 'even', 'collect'])
  assert.equal(sortItems(items, 'name')[0].slug, 'big')
})

test('the first page leaves out what only a search needs, and never what he sells', () => {
  const board = { items: [item('mod'), item('old_skin', { traded: false }), item('new_skin', { traded: false })], stock: { slugs: ['new_skin'] } }
  assert.deepEqual(firstBoard(board).items.map((one) => one.slug), ['mod', 'new_skin'])
  assert.deepEqual(stockOf(board).map((one) => one.slug), ['new_skin'])
})

test('a search takes the words in any order, in both languages', () => {
  const flow = item('primed_flow', { name: 'Primed Flow' })
  assert.ok(matchesItem(flow, 'flow  primed', 'Flujo'))
  assert.ok(matchesItem(flow, 'fluj', 'Flujo'))
  assert.ok(!matchesItem(flow, 'primed reach', 'Flujo'))
})

test('videos in the language of the reader come first, then the English ones, and no other', () => {
  const video = (id, language) => ({ id, language })
  const videos = [video('a', 'en'), video('b', 'pt'), video('c', 'es')]
  assert.deepEqual(pickVideos(videos, 'es', 3).map((one) => one.id), ['c', 'a'])
  assert.deepEqual(pickVideos(videos, 'de', 3).map((one) => one.id), ['a'])
  assert.equal(new Set(BARO_GUIDES.map((one) => one.id)).size, BARO_GUIDES.length)
  for (const guide of BARO_GUIDES) assert.match(guide.id, /^[\w-]{11}$/)
})

test('everything we recommend is something he has sold, with its reason in every language', () => {
  const sold = new Set(history.items.map((one) => one.slug))
  for (const slug of BARO_PICKS) {
    assert.ok(sold.has(slug), slug)
    for (const [code, { baro }] of Object.entries(messages)) assert.ok(baro.picks[slug], `${code} ${slug}`)
  }
})

test('every language has every text, with its placeholders', () => {
  const flat = (node, path = '') => Object.entries(node).flatMap(([key, value]) =>
    typeof value === 'object' ? flat(value, `${path}${key}.`) : [[path + key, value]])
  const holes = (text) => (text.match(/\{\w+\}/g) ?? []).sort().join()
  const english = flat(messages.en)
  assert.equal(Object.keys(messages).length, 13)
  for (const [code, texts] of Object.entries(messages)) {
    const own = Object.fromEntries(flat(texts))
    assert.deepEqual(Object.keys(own).sort(), english.map(([key]) => key).sort(), code)
    for (const [key, text] of english) assert.equal(holes(own[key]), holes(text), `${code} ${key}`)
  }
})

test('the sitemap has the pages of what can be traded', () => {
  assert.deepEqual(baroSitemapUrls({ items: [{ slug: 'primed_flow', traded: true }, { slug: 'a_skin', traded: false }, { slug: '../x', traded: true }] }),
    [{ loc: '/baro/primed_flow', _i18nTransform: true }])
  assert.throws(() => baroSitemapUrls({ error: 'x' }))
})

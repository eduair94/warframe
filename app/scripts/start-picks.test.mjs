import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mostAuctioned, mostSold } from '../app/utils/start-picks.ts'
import { spreadOf, spreadText } from '../app/utils/marketLookup.ts'

test('starting picks: what sells the most, never something nobody sells', () => {
  const item = (url_name, sell, volume) => ({ url_name, item_name: url_name, tags: [], market: { sell, volume } })
  const items = [item('slow', 10, 1), item('gone', 0, 900), item('fast', 20, 300), { url_name: 'bare', item_name: 'bare', tags: [] }]
  assert.deepEqual(mostSold(items).map((i) => i.url_name), ['fast', 'slow'])
  assert.deepEqual(mostSold(items, 1).map((i) => i.url_name), ['fast'])
  assert.equal(items[0].url_name, 'slow', 'the catalogue keeps its own order')
})

test('starting weapons: most auctions first, and the dearest among the ones at the cap', () => {
  const weapons = [
    { url_name: 'cheap', auctionCount: 100, minBuyout: 20 },
    { url_name: 'none', auctionCount: 0, minBuyout: null },
    { url_name: 'dear', auctionCount: 100, minBuyout: 300 },
    { url_name: 'few', auctionCount: 5, minBuyout: 900 },
  ]
  assert.deepEqual(mostAuctioned(weapons).map((w) => w.url_name), ['dear', 'cheap', 'few'])
})

test('a spread needs a seller and a buyer', () => {
  assert.equal(spreadOf({ sell: 60, buy: 0, diff: 60 }), null)
  assert.equal(spreadOf({ sell: 0, buy: 10, diff: 0 }), null)
  assert.equal(spreadOf(undefined), null)
  assert.equal(spreadOf({ sell: 125, buy: 600, diff: -475 }), null, 'a maxed arcane against a rank 0 one')
  assert.equal(spreadText({ sell: 60, buy: 0, diff: 60 }, String), '—')
  assert.equal(spreadText({ sell: 10, buy: 10, diff: 0 }, String), '0p')
  assert.equal(spreadText({ sell: 12, buy: 10, diff: 2 }, String), '2p')
})

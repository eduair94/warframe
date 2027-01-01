import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createErrorGate, createOutageGate, firstToday, isAutomatedBrowser, isLiveFeedRefused, isReportable, scrubEvent, scrubText } from '../app/utils/error-report.ts'

test('a render loop is reported once and a page load is capped', () => {
  const allow = createErrorGate({ max: 2, windowMs: Infinity, repeatMs: Infinity })
  assert.equal(allow(new Error('row 1 failed')), true)
  for (let i = 2; i < 3000; i++) assert.equal(allow(new Error(`row ${i} failed`)), false)
  assert.equal(allow(new Error('other')), true)
  assert.equal(allow(new Error('third')), false)
})

test('the server gate opens again when its window ends', () => {
  const allow = createErrorGate({ max: 1, windowMs: 1000, repeatMs: 1000 })
  assert.equal(allow(new Error('a'), 5000), true)
  assert.equal(allow(new Error('b'), 5500), false)
  assert.equal(allow(new Error('a'), 6000), true)
})

test('network failures, client errors and extensions are left out', () => {
  assert.equal(isReportable(new TypeError('Failed to fetch')), false)
  assert.equal(isReportable({ message: 'Page not found', statusCode: 404 }), false)
  assert.equal(isReportable({ message: 'x is undefined', stack: 'at chrome-extension://abc/a.js:1' }), false)
  assert.equal(isReportable(new TypeError("Cannot read properties of null (reading 'x')")), true)
  assert.equal(isReportable({ message: 'Server Error', statusCode: 500 }), true)
  assert.equal(isReportable(new TypeError('Failed to fetch dynamically imported module: https://a/b.js')), true)
})

test('on the server a failed call to our own API is reported', () => {
  const down = { message: '[GET] "http://127.0.0.1:3529/": <no response> fetch failed' }
  assert.equal(isReportable(down), false)
  assert.equal(isReportable(down, { server: true }), true)
  assert.equal(isReportable({ message: 'Page not found', statusCode: 404 }, { server: true }), false)
})

test('a live request its visitor left half sent is not an outage, a feed that is down is', () => {
  const failed = (message) => ({ statusCode: 502, cause: new TypeError('fetch failed', { cause: new Error(message) }) })
  const reported = (message, path) => isReportable(failed(message), { server: true, path })
  assert.equal(reported('other side closed', '/live-io/?EIO=4&transport=polling'), false)
  assert.equal(reported('connect ECONNREFUSED 127.0.0.1:3530', '/live-io/'), true)
  assert.equal(reported('connect ECONNRESET 127.0.0.1:3530', '/live-io/?EIO=4'), false) // restarting with a deploy
  assert.equal(reported('connect ECONNRESET 127.0.0.1:3529', '/api/site-reviews'), true)
  assert.equal(reported('other side closed', '/api/site-reviews'), true)
  assert.equal(reported('other side closed', undefined), true)
})

test('a live feed that a deploy restarts is not an outage, one that stays down is', () => {
  const refused = { statusCode: 502, cause: new TypeError('fetch failed', { cause: new Error('connect ECONNREFUSED 127.0.0.1:3530') }) }
  assert.equal(isLiveFeedRefused(refused, '/live-io/?EIO=4'), true)
  assert.equal(isLiveFeedRefused(refused, '/api/site-reviews'), false)
  assert.equal(isLiveFeedRefused(refused, undefined), false)

  const isDown = createOutageGate({ afterMs: 60_000, quietMs: 300_000 })
  // The three refusals of WARFRAME-C: one for each deploy.
  for (const at of ['2026-12-30T15:05:01Z', '2026-12-31T17:53:39Z', '2026-12-31T18:05:33Z']) assert.equal(isDown(Date.parse(at)), false)
  const start = Date.parse('2027-01-01T12:00:00Z')
  for (let s = 0; s < 60; s += 5) assert.equal(isDown(start + s * 1000), false)
  assert.equal(isDown(start + 60_000), true)
  assert.equal(isDown(start + 65_000), true)
  assert.equal(isDown(start + 400_000), false)
  // A quiet hour: one short visit every three minutes still tells of a feed that is down.
  const night = start + 3_600_000
  assert.deepEqual([0, 180, 360].map(s => isDown(night + s * 1000)), [false, true, true])
})

test('each error leaves a browser once a day, ten a day at most', () => {
  const data = new Map()
  const storage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) }
  const day = 86_400_000
  assert.equal(firstToday(storage, new Error('row 1'), day), true)
  assert.equal(firstToday(storage, new Error('row 2'), day + 5000), false)
  assert.equal(firstToday(storage, new Error('row 1'), 2 * day), true)
  for (const c of 'abcdefghi') assert.equal(firstToday(storage, new Error(c), 2 * day), true)
  assert.equal(firstToday(storage, new Error('eleventh'), 2 * day), false)
  const blocked = { getItem: () => { throw new Error('denied') }, setItem: () => {} }
  assert.equal(firstToday(blocked, new Error('x'), day), true)
})

test('events leave without visitor data', () => {
  const event = scrubEvent({
    user: { ip: '1.2.3.4' }, breadcrumbs: [{}], extra: { __serialized__: { email: 'me@mail.test' } }, request: { cookies: 'a=1' },
    exception: { values: [{
      value: 'bad https://site.test/account?oobCode=SECRET for me@mail.test',
      stacktrace: { frames: [{ filename: 'https://site.test/account?oobCode=SECRET' }] }
    }] }
  }, 'https://site.test/account?oobCode=SECRET')
  assert.deepEqual(event, {
    request: { url: 'https://site.test/account' },
    exception: { values: [{
      value: 'bad https://site.test/account for [email]',
      stacktrace: { frames: [{ filename: 'https://site.test/account' }] }
    }] }
  })
  assert.equal(scrubText('x'.repeat(900)).length, 500)
})

test('crawlers and automation do not report', () => {
  assert.equal(isAutomatedBrowser({ webdriver: true, userAgent: 'Mozilla/5.0' }), true)
  assert.equal(isAutomatedBrowser({ userAgent: 'Mozilla/5.0 (compatible; bingbot/2.0)' }), true)
  assert.equal(isAutomatedBrowser({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Safari/604.1' }), false)
})

test('the link scanner of Outlook is not an error of the site', () => {
  assert.equal(isReportable(new Error('Object Not Found Matching Id:2, MethodName:update, ParamCount:4')), false)
  assert.equal(isReportable(new Error('Object Not Found')), true)
})

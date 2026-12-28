import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createErrorGate, isAutomatedBrowser, isReportable, scrubEvent, scrubText } from '../app/utils/error-report.ts'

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

test('events leave without visitor data', () => {
  const event = scrubEvent({
    user: { ip: '1.2.3.4' }, breadcrumbs: [{}], request: { cookies: 'a=1' },
    exception: { values: [{ value: 'bad https://site.test/account?oobCode=SECRET for me@mail.test' }] }
  }, 'https://site.test/account?oobCode=SECRET')
  assert.deepEqual(event, {
    request: { url: 'https://site.test/account' },
    exception: { values: [{ value: 'bad https://site.test/account for [email]' }] }
  })
  assert.equal(scrubText('x'.repeat(900)).length, 500)
})

test('crawlers and automation do not report', () => {
  assert.equal(isAutomatedBrowser({ webdriver: true, userAgent: 'Mozilla/5.0' }), true)
  assert.equal(isAutomatedBrowser({ userAgent: 'Mozilla/5.0 (compatible; bingbot/2.0)' }), true)
  assert.equal(isAutomatedBrowser({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Safari/604.1' }), false)
})

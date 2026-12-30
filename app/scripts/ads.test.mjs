import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import vm from 'node:vm'
import {
  AD_FREE_AMOUNTS, AD_FREE_HINT_KEY, AD_FREE_MONTHS, AD_FREE_PAINT_SCRIPT, ADSENSE_CLIENT,
  adAfterSection, adsAllowedOn, adsAreLive, hintIsFree, hintIsFresh, openPayMethods, parseHint,
  PAY_METHODS
} from '../app/utils/ads.ts'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')
const NOW = Date.parse('2027-02-01T00:00:00Z')

test('there are no ads without a start date, before it, or with a wrong one', () => {
  for (const since of [undefined, '', 'soon', '2027-02-02']) assert.equal(adsAreLive(since, NOW), false, String(since))
  assert.equal(adsAreLive('2027-01-15', NOW), true)
})

test('account, payment and privacy pages carry no ads in any language', () => {
  for (const path of ['/account', '/es/account', '/zh-hans/ad-free', '/ad-free/', '/privacy', '/es/terms']) {
    assert.equal(adsAllowedOn(path), false, path)
  }
  for (const path of ['/', '/es', '/set/ash_prime_set', '/guides/endo', '/es/guides/account']) {
    assert.equal(adsAllowedOn(path), true, path)
  }
})

test('a guide has at most two units and none after its last section', () => {
  const units = (total) => Array.from({ length: total }, (_, i) => adAfterSection(i, total)).filter(Boolean).length
  assert.deepEqual([1, 2, 3, 7, 8, 30].map(units), [0, 0, 1, 1, 2, 2])
})

test('a stored answer is only used for its own account, while fresh and well formed', () => {
  const hint = { uid: 'ana', active: true, until: '2027-06-01T00:00:00Z', checkedAt: NOW - 3_600_000 }
  assert.deepEqual(parseHint(JSON.stringify(hint)), hint)
  for (const raw of [null, '', '{', '[]', '{"uid":1,"checkedAt":2}']) assert.equal(parseHint(raw), null)
  assert.equal(hintIsFresh(hint, 'ana', NOW), true)
  assert.equal(hintIsFresh(hint, 'bruno', NOW), false)
  assert.equal(hintIsFresh(hint, 'ana', NOW + 7 * 3_600_000), false)
  assert.equal(hintIsFree(hint, NOW), true)
  assert.equal(hintIsFree(hint, Date.parse('2027-06-02')), false)
  // Paid before the first ad: active, and the period has no end yet.
  assert.equal(hintIsFree({ ...hint, until: null }, NOW), true)
  assert.equal(hintIsFree({ ...hint, active: false, until: null }, NOW), false)
})

test('the head script hides ads only for a signed-in account whose period still runs', () => {
  const run = (stored, session) => {
    const classes = []
    vm.runInNewContext(AD_FREE_PAINT_SCRIPT, {
      localStorage: { getItem: (key) => ({ [AD_FREE_HINT_KEY]: stored, wf_auth_hint: session })[key] ?? null },
      document: { documentElement: { classList: { add: (name) => classes.push(name) } } },
      Date, JSON
    })
    return classes.length === 1
  }
  const until = (days) => JSON.stringify({ uid: 'ana', active: true, until: new Date(Date.now() + days * 86_400_000).toISOString() })
  assert.equal(run(until(5), '1'), true)
  assert.equal(run(until(-5), '1'), false)
  assert.equal(run(until(5), null), false)
  assert.equal(run('{"active":true,"until":null}', '1'), true)
  assert.equal(run('{"active":false,"until":null}', '1'), false)
  assert.equal(run('{', '1'), false)
  assert.equal(run(null, '1'), false)
})

test('only the ways to pay that the server has keys for are offered', () => {
  assert.deepEqual(openPayMethods('paypal,crypto'), ['paypal', 'crypto'])
  assert.deepEqual(openPayMethods('crypto'), ['crypto'])
  assert.deepEqual(openPayMethods(''), [])
  assert.deepEqual(openPayMethods(undefined), [])
})

test('the page offers what the API sells, and ads.txt names the account the page uses', () => {
  const rules = read('../../services/adFreeRules.ts')
  assert.deepEqual(JSON.parse(rules.match(/AD_FREE_AMOUNTS = (\[[^\]]+\])/)[1]), [...AD_FREE_AMOUNTS])
  assert.equal(Number(rules.match(/AD_FREE_MONTHS = (\d+)/)[1]), AD_FREE_MONTHS)
  assert.deepEqual(JSON.parse(rules.match(/PAY_PROVIDERS = (\[[^\]]+\])/)[1]), [...PAY_METHODS])
  assert.match(read('../public/ads.txt'), new RegExp(`^google\\.com, ${ADSENSE_CLIENT.replace('ca-', '')}, DIRECT, f08c47fec0942fa0`))
})

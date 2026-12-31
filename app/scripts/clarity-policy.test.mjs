import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { mayRecord, needsConsent } from '../app/utils/clarity-policy.ts'
import { trackEvent } from '../app/composables/useAnalytics.ts'

afterEach(() => { delete globalThis.window })

const visit = { projectId: 'abcdefghij', timeZone: 'America/Montevideo', automated: false, path: '/es/circuit', search: '' }

test('recording needs consent in the EEA, the UK and Switzerland, and where the place is unknown', () => {
  for (const zone of ['Europe/Madrid', 'Europe/London', 'Europe/Zurich', 'Atlantic/Canary', 'Asia/Nicosia', 'America/Marigot', 'UTC', 'Etc/GMT', '', undefined]) {
    assert.equal(needsConsent(zone), true, String(zone))
  }
  for (const zone of ['America/Montevideo', 'Asia/Shanghai', 'Europe/Moscow', 'Europe/Istanbul']) {
    assert.equal(needsConsent(zone), false, zone)
  }
})

test('no project, bots, Global Privacy Control, the account page and sign-in links are never recorded', () => {
  assert.equal(mayRecord(visit), true)
  assert.equal(mayRecord({ ...visit, projectId: '' }), false)
  assert.equal(mayRecord({ ...visit, automated: true }), false)
  assert.equal(mayRecord({ ...visit, globalPrivacyControl: true }), false)
  assert.equal(mayRecord({ ...visit, path: '/es/account' }), false)
  assert.equal(mayRecord({ ...visit, search: '?mode=signIn&oobCode=x' }), false)
})

test('the next document does not record a sign-in referrer', () => {
  assert.equal(mayRecord({ ...visit, referrer: 'https://tennoledger.com/ru/account?magic=1&oobCode=example' }), false)
  assert.equal(mayRecord({ ...visit, referrer: 'https://tennoledger.com/?utm_source=guide' }), true)
  assert.equal(mayRecord({ ...visit, search: '?%6fobCode=example' }), false)
})

test('Clarity receives outcome names only, and its failures stay contained', () => {
  const calls = []
  globalThis.window = { dataLayer: [], clarity: (...args) => calls.push(args) }
  trackEvent('market_open', { item_name: 'ash_prime_set' })
  trackEvent('scroll_depth', { percent_scrolled: 50 })
  assert.deepEqual(calls, [['event', 'market_open']])
  window.clarity = () => { throw new Error('third party') }
  assert.doesNotThrow(() => trackEvent('market_open'))
  assert.equal(window.dataLayer.length, 3)
})

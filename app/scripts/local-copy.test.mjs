import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { isLocalCopy } from '../app/utils/local-copy.ts'
import * as privacy from '../app/utils/clarity-policy.ts'

test('a copy on a machine or a private network is local; every public address is measured', () => {
  for (const host of ['localhost', 'app.localhost', '127.0.0.1', '127.1.2.3', '[::1]', '0.0.0.0', '10.0.0.7', '192.168.0.20', '172.16.4.1', 'omen.local', '', 'omen17', 'localhost.', 'router.lan', '100.100.4.5', '169.254.1.2', '[fe80::1]', '[fd00::1]'])
    assert.equal(isLocalCopy(host), true, host)
  for (const host of ['tennoledger.com', 'www.tennoledger.com', 'warframe-app.digitalshopuy.com', 'localhost.example.com', '10.example.com', '172.32.0.1', '127.0.0.1.nip.io', 'translate.goog', 'tennoledger.com.', '100.63.0.1', '100.128.0.1', '[2606:4700::1]'])
    assert.equal(isLocalCopy(host), false, host)
})

// Run the plugin itself, including its initial page view and first-interaction handler.
async function analytics(href, referrer = '') {
  const source = await readFile(new URL('../app/plugins/analytics.client.ts', import.meta.url), 'utf8')
  const { transform } = await import('esbuild')
  const { code } = await transform(source.replace(/^import .*$/gm, '').replaceAll('import.meta.client', 'true'), { loader: 'ts', format: 'cjs' })
  const touched = []
  const events = []
  const handlers = {}
  const mounted = []
  const location = new URL(href)
  const win = {
    location, referrer, innerWidth: 1200,
    addEventListener(type, fn) { touched.push(type); handlers[type] = fn },
    removeEventListener(type) { delete handlers[type] },
  }
  const module = { exports: {} }
  const context = {
    module, exports: module.exports, defineNuxtPlugin: setup => setup, isLocalCopy, ...privacy,
    window: win, document: win, navigator: {}, requestAnimationFrame: fn => fn(),
    setTimeout: fn => { handlers.timer = fn },
    useRouter: () => ({ currentRoute: { value: { path: location.pathname } } }),
    useGtag: () => ({ initialize: () => touched.push('tag') }), useRuntimeConfig: () => ({ public: {} }),
    setUserProperties: () => touched.push('properties'), trackEvent: (name, data) => events.push({ name, data }),
    toolFromPath: () => 'home', flushPendingEvents: () => touched.push('flush'),
  }
  new Function(...Object.keys(context), code)(...Object.values(context))
  module.exports.default({
    hook(name, fn) { touched.push(name); if (name === 'app:mounted') mounted.push(fn) },
    runWithContext: fn => fn(), $i18n: { locale: { value: 'en' } },
  })
  for (const fn of mounted) await fn()
  return { touched, events, location, interact: () => handlers.pointerdown?.(), timer: () => handlers.timer?.() }
}

test('on a local copy the analytics plugin starts nothing', async () => {
  assert.deepEqual((await analytics('https://127.0.0.1/')).touched, [])
  assert.ok((await analytics('https://tennoledger.com/')).touched.includes('properties'))
})

test('an email sign-in waits for a clean address and buffers only the bare page URL', async () => {
  const page = 'https://tennoledger.com/ru/account'
  const visit = await analytics(page + '?magic=1&apiKey=example&oobCode=private&mode=signIn')
  visit.timer()
  visit.interact()
  assert.equal(visit.touched.includes('tag'), false)
  assert.equal(visit.events[0].data.page_location, page)
  visit.location.search = ''
  visit.interact()
  assert.deepEqual(visit.touched.slice(-2), ['tag', 'flush'])
})

test('the passive timer also waits on Firebase deep links', async () => {
  const callback = encodeURIComponent('https://tennoledger.com/account?oobCode=private')
  for (const key of ['link', 'deep_link_id']) {
    const visit = await analytics('https://tennoledger.com/account?' + key + '=' + callback)
    visit.timer()
    assert.equal(visit.touched.includes('tag'), false)
    assert.equal(visit.events[0].data.page_location, 'https://tennoledger.com/account')
  }
})

test('a sign-in referrer keeps the tag off even on another page, ordinary referrals still work', async () => {
  const href = 'https://tennoledger.com/circuit?utm_source=guide'
  const visit = await analytics(href, 'https://tennoledger.com/account?oobCode=private')
  visit.interact()
  assert.deepEqual(visit.touched, [])
  assert.deepEqual(visit.events, [])
  const normal = await analytics(href, 'https://www.google.com/')
  normal.interact()
  assert.ok(normal.touched.includes('tag'))
  assert.equal(normal.events[0].data.page_location, href)
  assert.equal(normal.events[0].data.page_referrer, 'https://www.google.com/')
})

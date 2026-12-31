import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { transform } from 'esbuild'
import { parseActionCodeURL } from 'firebase/auth'
import { createPinia, defineStore } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { isLocalCopy } from '../app/utils/local-copy.ts'
import * as privacy from '../app/utils/clarity-policy.ts'
import * as reporting from '../app/utils/error-report.ts'
import * as firebaseConfig from '../app/utils/firebaseConfig.ts'

test('a copy on a machine or a private network is local; every public address is measured', () => {
  for (const host of ['localhost', 'app.localhost', '127.0.0.1', '127.1.2.3', '[::1]', '0.0.0.0', '10.0.0.7', '192.168.0.20', '172.16.4.1', 'omen.local', '', 'omen17', 'localhost.', 'router.lan', '100.100.4.5', '169.254.1.2', '[fe80::1]', '[fd00::1]'])
    assert.equal(isLocalCopy(host), true, host)
  for (const host of ['tennoledger.com', 'www.tennoledger.com', 'warframe-app.digitalshopuy.com', 'localhost.example.com', '10.example.com', '172.32.0.1', '127.0.0.1.nip.io', 'translate.goog', 'tennoledger.com.', '100.63.0.1', '100.128.0.1', '[2606:4700::1]'])
    assert.equal(isLocalCopy(host), false, host)
})

// Run the client code with a separate window and module state per visit.
async function client(file, globals, imports = {}) {
  const source = await readFile(new URL('../app/' + file + '.ts', import.meta.url), 'utf8')
  const { code } = await transform(source, {
    loader: 'ts', format: 'cjs', define: { 'import.meta.client': 'true' }, supported: { 'dynamic-import': false },
  })
  const module = { exports: {} }
  const context = { module, exports: module.exports, require: id => imports[id], ...globals }
  new Function(...Object.keys(context), code)(...Object.values(context))
  return module.exports
}

async function analytics(href, referrer = '', plugin = 'analytics') {
  const touched = []
  const events = []
  const handlers = {}
  const mounted = []
  const location = new URL(href)
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:page*', component: {} }] })
  router.afterEach((to, _from, failure) => { if (!failure) location.href = new URL(to.fullPath, href).href })
  await router.push(location.pathname + location.search + location.hash)
  const win = {
    location, referrer, innerWidth: 1200,
    history: { replaceState(_state, _title, url) { location.href = new URL(url, href).href } },
    head: { appendChild(script) { touched.push(script.src) } }, createElement: () => ({}),
    addEventListener(type, fn) { touched.push(type); handlers[type] = fn },
    removeEventListener(type) { delete handlers[type] },
  }
  const layer = await client('composables/useAnalytics', { window: win })
  const context = {
    defineNuxtPlugin: setup => setup,
    window: win, document: win, navigator: {}, requestAnimationFrame: fn => fn(),
    Intl: { DateTimeFormat: () => ({ resolvedOptions: () => ({ timeZone: 'America/Montevideo' }) }) },
    setTimeout: fn => { handlers.timer = fn },
    useRouter: () => router,
    useGtag: () => ({ initialize() { touched.push('tag'); win.dataLayer = [] } }),
    useRuntimeConfig: () => ({ public: { clarityId: 'abcdefghij' } }),
  }
  const setup = await client('plugins/' + plugin + '.client', context, {
    '~/utils/local-copy': { isLocalCopy }, '~/utils/clarity-policy': privacy, '~/utils/error-report': reporting,
    '~/composables/useAnalytics': {
      ...layer,
      setUserProperties(props) { touched.push('properties'); layer.setUserProperties(props) },
      trackEvent(name, data) { touched.push('event'); events.push({ name, data }); layer.trackEvent(name, data) },
      flushPendingEvents() { touched.push('flush'); layer.flushPendingEvents() },
    },
  })
  setup.default({
    hook(name, fn) { touched.push(name); if (name === 'app:mounted') mounted.push(fn) },
    runWithContext: fn => fn(), $i18n: { locale: { value: 'en' } },
  })
  for (const fn of mounted) await fn()
  return { touched, events, win, router, handlers, interact: () => handlers.pointerdown?.(), timer: () => handlers.timer?.() }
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
  await visit.router.replace('/ru/account')
  visit.interact()
  assert.deepEqual(visit.touched.slice(-2), ['tag', 'flush'])
  assert.equal(visit.win.dataLayer[1][2].page_location, page)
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

const page = 'https://tennoledger.com/ru/account'
const query = '?apiKey=example&oobCode=private&mode=signIn'
const circuit = 'https://tennoledger.com/circuit'

test('Firebase accepts a query in the fragment. Neither plugin may expose it', async () => {
  const url = page + '#/' + query
  assert.equal(parseActionCodeURL(url).operation, 'EMAIL_SIGNIN')
  const visit = await analytics(url)
  visit.interact()
  visit.timer()
  assert.equal(visit.touched.includes('tag'), false)
  assert.equal(visit.events[0].data.page_location, page)
})

test('Clarity checks the full address and the referring document before it starts', async () => {
  for (const [url, referrer] of [[circuit + '#/' + query, ''], [circuit, page + query]]) {
    const blocked = await analytics(url, referrer, 'clarity')
    blocked.interact()
    assert.deepEqual(blocked.touched, [])
  }
  const clean = await analytics(circuit, page + '?utm_campaign=winter', 'clarity')
  clean.interact()
  assert.ok(clean.touched.includes('https://www.clarity.ms/tag/abcdefghij'))
})

test('a callback inside a return URL stays private, including repeated and encoded keys', async () => {
  for (const suffix of [
    '?next=' + encodeURIComponent(page + query),
    '?link=' + encodeURIComponent(page + '?deep_link_id=' + encodeURIComponent(page + '?%6fobCode=private')),
    '?wrong=%ZZ&%6fobCode=private',
    '?utm_source=guide?OobCode=',
    '?continueUrl=' + encodeURIComponent(page + '?%6fobCode=private'),
    '?arg=&arg=' + encodeURIComponent(page + '?token=private'),
    '#access_token=private',
  ]) {
    const visit = await analytics(circuit + suffix)
    visit.timer()
    assert.equal(visit.touched.includes('tag'), false, suffix)
    assert.equal(visit.events[0].data.page_location, circuit)
    assert.deepEqual((await analytics(circuit, page + suffix)).touched, [])
  }
})

test('a link with campaign parameters alone still counts as a referral', async () => {
  const referrer = circuit + '?link=' + encodeURIComponent(page + '?utm_source=guide')
  const visit = await analytics(circuit, referrer)
  visit.timer()
  assert.ok(visit.touched.includes('tag'))
  assert.equal(visit.events[0].data.page_referrer, referrer)
})

test('an error or outbound click during sign-in cannot put the credential back in the queue', async () => {
  const visit = await analytics(page + query)
  visit.handlers.unhandledrejection({ reason: new Error('Failed on ' + page + query) })
  const click = href => visit.handlers.click({ target: { closest: () => ({
    closest: () => null, getAttribute: () => href, textContent: 'Open',
  }) } })
  click('https://example.org/' + query)
  click('https://example.org/guide')
  await visit.router.replace('/ru/account')
  visit.interact()
  assert.doesNotMatch(JSON.stringify(visit.win.dataLayer), /private/)
  assert.match(JSON.stringify(visit.win.dataLayer), /example.org\/guide/)
})

// Only the SDK's network and persistence are fake. The store, router and event buffer run together.
async function account(visit, signInWithEmailLink) {
  const store = await client('stores/auth', {
    window: visit.win, useRouter: () => visit.router, useRuntimeConfig: () => ({ public: {} }),
  }, {
    pinia: { defineStore }, '../utils/firebaseConfig': firebaseConfig,
    '~/utils/safe-storage': { readStored: () => 'test@example.org', writeStored() {} },
    'firebase/app': { getApps: () => [{}] },
    'firebase/auth': {
      getAuth: () => ({}), async setPersistence() {}, onAuthStateChanged() {}, async getRedirectResult() {},
      isSignInWithEmailLink: (_, url) => parseActionCodeURL(url)?.operation === 'EMAIL_SIGNIN',
      signInWithEmailLink,
    },
  })
  return store.useAuthStore(createPinia())
}

test('after a slow sign-in, Back and locale links stay clean and passive tracking resumes once', async () => {
  const visit = await analytics(page + query)
  const store = await account(visit, async (_, email, href) => {
    assert.equal(href, page + query)
    assert.equal(email, 'test@example.org')
    visit.timer()
    assert.equal(visit.win.dataLayer, undefined)
  })
  assert.equal(await store.completeMagicLink(), 'signed-in')
  assert.equal(visit.win.location.href, page)
  assert.equal(visit.router.currentRoute.value.fullPath, '/ru/account')
  assert.equal(visit.router.options.history.location, '/ru/account')
  assert.equal(visit.win.dataLayer[1][2].page_location, page)
  visit.interact()
  assert.equal(visit.touched.filter(item => item === 'tag').length, 1)
  await visit.router.push('/circuit')
  visit.router.back()
  assert.equal(visit.router.options.history.location, '/ru/account')
})

test('a late sign-in result never removes the next page’s query or starts tracking over a private history entry', async () => {
  const visit = await analytics(page + query)
  const store = await account(visit, async () => {
    await visit.router.push('/circuit?utm_source=guide')
    throw Object.assign(new Error('Expired'), { code: 'auth/expired-action-code' })
  })
  assert.equal(await store.completeMagicLink(), 'error')
  assert.equal(store.error, 'expired-link')
  assert.equal(visit.win.location.href, circuit + '?utm_source=guide')
  visit.timer()
  assert.equal(visit.win.dataLayer, undefined)
})

test('an aborted cleanup hides the code in the address bar and keeps Analytics off the stale route', async () => {
  const visit = await analytics(page + query)
  const store = await account(visit, async () => {})
  visit.router.beforeEach(() => false)
  assert.equal(await store.completeMagicLink(), 'signed-in')
  assert.equal(visit.win.location.href, page)
  visit.timer()
  assert.equal(visit.win.dataLayer, undefined)
})

test('a new sign-in link opens outside a running recording, without publishing the URL to SPA history', async () => {
  const visit = await analytics(circuit)
  visit.interact()
  await visit.router.push('/ru/account')
  assert.equal(visit.router.currentRoute.value.path, '/ru/account')
  const next = []
  visit.win.location.assign = url => next.push(url)
  await visit.router.push('/ru/account' + query)
  assert.equal(visit.router.currentRoute.value.fullPath, '/ru/account')
  assert.deepEqual(next, [page + query])
})

test('a fragment callback on the current page must change documents and keep the code out of search', async () => {
  for (const suffix of ['', '/']) {
    const visit = await analytics(page + suffix)
    visit.interact()
    const next = []
    visit.win.location.assign = url => next.push(new URL(url))
    await visit.router.push('/ru/account' + suffix + '#/' + query)
    assert.equal(next.length, 1)
    assert.notEqual(next[0].pathname, visit.win.location.pathname)
    assert.equal(next[0].search, '')
    assert.equal(parseActionCodeURL(next[0].href).operation, 'EMAIL_SIGNIN')
  }
})

test('an active tag cannot see a redirect carrying a code on another tool', async () => {
  const visit = await analytics(circuit)
  visit.interact()
  const next = []
  visit.win.location.assign = url => next.push(url)
  await visit.router.push('/circuit?utm_source=guide#code')
  assert.equal(visit.router.currentRoute.value.fullPath, '/circuit?utm_source=guide#code')
  const path = '/circuit?next=' + encodeURIComponent(page + query)
  await visit.router.push(path)
  assert.deepEqual(next, ['https://tennoledger.com' + path])
  assert.equal(visit.router.currentRoute.value.fullPath, '/circuit?utm_source=guide#code')
})

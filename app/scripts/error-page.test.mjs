import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer, request } from 'node:http'
import { test } from 'node:test'
import { tsImport } from 'tsx/esm/api'
import * as vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import errorMessages from '../i18n/messages/error.ts'
import { loadSsrComponent } from './helpers/ssr-component.mjs'

const lookup = (messages, key) => key.split('.').reduce((node, part) => node?.[part], messages)

async function render(messages, statusCode) {
  let head
  const page = await loadSsrComponent(new URL('../app/error.vue', import.meta.url), {
    ref: vue.ref, computed: vue.computed, onMounted: () => {}, nextTick: vue.nextTick,
    // vue-i18n's contract: a key with no message comes back as the key.
    useI18n: () => ({ locale: vue.ref('es'), locales: vue.ref([{ code: 'es', language: 'es-ES' }]), t: (key, params = {}) => (lookup(messages, key) ?? key).replace('{code}', params.code) }),
    useLocalePath: () => path => path, clearError: () => {}, useHead: input => { head = input },
    useFeedback: () => ({ used: vue.ref(false), openFeedback: () => {} }),
  })
  const html = await renderToString(vue.createSSRApp(page, { error: { statusCode } }))
  return { html, title: head.title.value, lang: head.htmlAttrs.lang }
}

for (const statusCode of [404, 500]) {
  test(`${statusCode}: a page whose locale messages never loaded reads as text, not as keys`, async () => {
    const { html, title, lang } = await render({}, statusCode)
    assert.equal(lang, 'en', 'the words are English, so the page says so')
    assert.doesNotMatch(html + title, /error404\.|nav\.items\./)
    assert.match(title, statusCode === 404 ? /^404 · These coordinates lead nowhere$/ : /^500 · A rift has destabilized$/)
    assert.match(html, new RegExp(`Error ${statusCode}`))
  })
}

test('loaded messages keep the visitor language', async () => {
  const { title, html, lang } = await render(errorMessages.es, 404)
  assert.equal(lang, 'es-ES')
  assert.equal(title, `404 · ${errorMessages.es.error404.title404}`)
  assert.match(html, new RegExp(errorMessages.es.error404.homeCta))
})

/** Asks the real middleware, below the real h3: it decodes `event.path` before a middleware sees it. */
async function askMiddleware(t) {
  const { createApp, createError, defineEventHandler, send, sendRedirect, setResponseStatus, toNodeListener } = await import('h3')
  Object.assign(globalThis, { createError, defineEventHandler, send, sendRedirect, setResponseStatus })
  globalThis.tidyAddress = (await tsImport('../server/utils/tidy-address.ts', import.meta.url)).tidyAddress
  const { default: handler } = await import('../server/middleware/bad-address.ts')
  // What reaches onError is drawn by Nuxt as a whole page.
  let drawn = 0
  const app = createApp({ onError: () => { drawn++ } })
  app.use(handler)
  app.use(defineEventHandler(() => 'page'))
  const server = createServer(toNodeListener(app)).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  // http.request sends the path as written; fetch would tidy it first.
  const ask = async (path, method = 'GET') => {
    const [response] = await once(request({ port: server.address().port, host: '127.0.0.1', path, method, agent: false }).end(), 'response')
    response.resume()
    return [response.statusCode, response.headers.location].filter(Boolean).join(' ')
  }
  return Object.assign(ask, { drawn: () => drawn })
}

test('an address that is no text, or the path of a picture, is a 404 at once; every readable one passes', async (t) => {
  const ask = await askMiddleware(t)
  // Drawn as a page, a half escape broke the answer itself: Cloudflare showed its own 520.
  for (const path of ['/set/%FF', '/%E0%A4%A']) assert.equal(await ask(path), '404', path)
  assert.equal(ask.drawn(), 0)
  // The path of a picture of warframe.market is no page of ours, below whatever page a crawler found it.
  const drawnBefore = ask.drawn()
  for (const path of ['/ja/items/images/en/thumbs/heat.49a8.128x128.png', '/set/sub_icons/weapon/prime_head_128x128.png', '/zh-hans/riven_item/images/venato.b926.png', '/relic/items/unknown.thumb.png']) {
    assert.equal(await ask(path), '404', path)
  }
  assert.equal(ask.drawn(), drawnBefore, 'a crawler of pictures costs no page')
  for (const path of ['/set/saryn_prime_set', '/es/gu%C3%ADa?q=%FF', '/', '/zh-hans/set/https:%2F%2Fwarframe.market%2Fitems%2FAsh', '/_ipx/w_200/https://warframe.market/a.png', '/Circuit', '/?next=//ES/x', '/%09/evil.test', '/%5Cevil.test', '/%2Fevil.test']) {
    assert.equal(await ask(path), '200', path)
  }
})

test('an address with only its form wrong moves to the right one, and never to another site', async (t) => {
  const ask = await askMiddleware(t)
  const moves = {
    '//circuit': '/circuit', '/ZH-HANS/circuit?a=1&b=??': '/zh-hans/circuit?a=1&b=??', '/Es': '/es', '/Es?a=/B': '/es?a=/B', '///RU//set/x': '/ru//set/x',
    '//evil.test/a': '/evil.test/a', '/\\\\evil.test': '/evil.test', '//\\evil.test': '/evil.test',
    // A tab, a backslash or a line break stays escaped: decoded, a browser reads the first two as `//evil.test`.
    '//%09/evil.test': '/%09/evil.test', '//%09%5Cevil.test': '/%09%5Cevil.test', '//%5Cevil.test': '/%5Cevil.test', '//%0A/x': '/%0A/x',
    '/RU/set/%D0%9B': '/ru/set/%D0%9B', '//%E4%BD%A0': '/%E4%BD%A0', '/ES/a%3Fb': '/es/a%3Fb',
  }
  for (const [from, to] of Object.entries(moves)) {
    assert.equal(await ask(from), `301 ${to}`, from)
    assert.equal(new URL(to, 'https://tennoledger.com').host, 'tennoledger.com', to)
  }
  assert.equal(await ask('//circuit', 'POST'), '200')
  for (const raw of ['//\t/evil.test', '//\u4f60', '*']) assert.equal(tidyAddress(raw), raw, 'left alone')
})

test('the usual other name of a language or a page reaches it, and the names of ours stay', async (t) => {
  const ask = await askMiddleware(t)
  const moves = {
    '/missions': '/mission', '/zh-cn': '/zh-hans', '/zh/circuit?a=1': '/zh-hans/circuit?a=1', '/ZH-TW/missions': '/zh-hant/mission',
    '/pt-br/set/ash_prime_set': '/pt/set/ash_prime_set', '/relics/lith_c7_relic': '/relic/lith_c7_relic', '/guide': '/guides',
    '/rivens': '/riven-value', '/prices': '/', '/zh-hans/market': '/zh-hans', '/es/price?x=1': '/es?x=1', '//missions': '/mission',
  }
  for (const [from, to] of Object.entries(moves)) assert.equal(await ask(from), `301 ${to}`, from)
  for (const path of ['/mission', '/zh-hans', '/pt/relic', '/set/missions', '/guides/relics', '/prices/x', '/constructor', '/__proto__/missions', '/toString', '/?to=/missions', '/es']) {
    assert.equal(await ask(path), '200', path)
  }
})

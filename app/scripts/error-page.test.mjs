import assert from 'node:assert/strict'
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

test('an address that is no text is a 404 at once; every readable one passes', async () => {
  globalThis.defineEventHandler = (handler) => handler
  globalThis.createError = (fields) => Object.assign(new Error('refused'), fields)
  const moved = []
  globalThis.sendRedirect = (event, to, code) => { moved.push([event.path, code, to]); return 'moved' }
  globalThis.tidyAddress = (await tsImport('../server/utils/tidy-address.ts', import.meta.url)).tidyAddress
  const { default: handler } = await import('../server/middleware/bad-address.ts')
  const check = (event) => handler({ method: 'GET', ...event })
  for (const path of ['/set/%FF', '/%E0%A4%A']) assert.throws(() => check({ path }), { statusCode: 404 })
  // The path of a picture of warframe.market is no page of ours, below whatever page a crawler found it.
  for (const path of ['/ja/items/images/en/thumbs/heat.49a8.128x128.png', '/set/sub_icons/weapon/prime_head_128x128.png']) {
    assert.throws(() => check({ path }), { statusCode: 404 })
  }
  for (const path of ['/set/saryn_prime_set', '/es/gu%C3%ADa?q=%FF', '/', '/zh-hans/set/https:%2F%2Fwarframe.market%2Fitems%2FAsh', '/_ipx/w_200/https://warframe.market/a.png', '/Circuit', '/?next=//ES/x']) {
    assert.equal(check({ path }), undefined, path)
  }
  assert.deepEqual(moved, [])

  for (const path of ['//circuit', '/ZH-HANS/circuit?a=1&b=??', '/Es', '///RU//set/x', '//evil.test/a', '/\\\\evil.test', '//\\evil.test']) assert.equal(check({ path }), 'moved', path)
  assert.deepEqual(moved.map(([, code, to]) => `${code} ${to}`), ['301 /circuit', '301 /zh-hans/circuit?a=1&b=??', '301 /es', '301 /ru//set/x', '301 /evil.test/a', '301 /evil.test', '301 /evil.test'])
  assert.equal(check({ path: '//circuit', method: 'POST' }), undefined)
})

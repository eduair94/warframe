import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import errorMessages from '../i18n/messages/error.ts'
import { loadSsrComponent } from './helpers/ssr-component.mjs'

const lookup = (messages, key) => key.split('.').reduce((node, part) => node?.[part], messages)

async function render(messages, statusCode) {
  let head
  const page = await loadSsrComponent(new URL('../app/error.vue', import.meta.url), {
    computed: vue.computed, onMounted: () => {}, nextTick: vue.nextTick,
    // vue-i18n's contract: a key with no message comes back as the key.
    useI18n: () => ({ t: (key, params = {}) => (lookup(messages, key) ?? key).replace('{code}', params.code) }),
    useLocalePath: () => path => path, clearError: () => {}, useHead: input => { head = input },
    useFeedback: () => ({ used: vue.ref(false), openFeedback: () => {} }),
  })
  const html = await renderToString(vue.createSSRApp(page, { error: { statusCode } }))
  return { html, title: head.title.value }
}

for (const statusCode of [404, 500]) {
  test(`${statusCode}: a page whose locale messages never loaded reads as text, not as keys`, async () => {
    const { html, title } = await render({}, statusCode)
    assert.doesNotMatch(html + title, /error404\.|nav\.items\./)
    assert.match(title, statusCode === 404 ? /^404 · These coordinates lead nowhere$/ : /^500 · A rift has destabilized$/)
    assert.match(html, new RegExp(`Error ${statusCode}`))
  })
}

test('loaded messages keep the visitor language', async () => {
  const { title, html } = await render(errorMessages.es, 404)
  assert.equal(title, `404 · ${errorMessages.es.error404.title404}`)
  assert.match(html, new RegExp(errorMessages.es.error404.homeCta))
})

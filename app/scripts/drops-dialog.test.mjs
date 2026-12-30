import assert from 'node:assert/strict'
import { test } from 'node:test'
import dayjs from 'dayjs'
import relativeTime from 'dayjs/plugin/relativeTime.js'
import * as vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import dropDialog from '../i18n/messages/dropDialog.ts'
import { buildItemIndex, marketSignal, priceOrDash, resolveMarketItem, spreadText } from '../app/utils/marketLookup.ts'
import { loadSsrComponent } from './helpers/ssr-component.mjs'

const NOT_TRADED = dropDialog.es.dropDialog.market.notTraded
const names = { continuity: 'Continuidad' }
const row = { item_name: 'Continuity', url_name: 'continuity', tags: [], market: { buy: 5, sell: 9, volume: 40 } }

async function loadDialog(store) {
  const dialog = await loadSsrComponent(new URL('../app/components/DropLocationsDialog.vue', import.meta.url), {
    ref: vue.ref, computed: vue.computed, watch: vue.watch, encodeURIComponent, useReturnFocus: () => {},
    buildItemIndex, resolveMarketItem, marketSignal, itemWikiUrl: () => '',
    useI18n: () => ({ t: key => key.split('.').reduce((node, part) => node?.[part], dropDialog.es) ?? key }),
    useItemTag: () => ({ tagName: tag => tag }),
    useLocalePath: () => path => path, useApiBase: () => '', useItemsStore: () => store,
    useAnalytics: () => ({ trackAction: () => {}, trackMarketOpen: () => {} }),
    useItemThumb: () => ({ itemThumb: () => 'none', THUMB_PLACEHOLDER: 'none' }),
    useLocalizedName: () => ({ localName: (_, urlName, fallback) => names[urlName] ?? fallback }),
    $fetch: async () => ({ missions: [], relics: [] }),
  }, { dayjs: { default: dayjs }, 'dayjs/plugin/relativeTime': { default: relativeTime } })
  return dialog
}

async function render(store) {
  const app = vue.createSSRApp(await loadDialog(store), { modelValue: true, itemName: 'Continuity', urlName: 'continuity' })
  app.component('VDialog', { inheritAttrs: false, setup: (_, { slots }) => () => slots.default() })
  Object.assign(app.config.globalProperties, { priceOrDash, spreadText }) // Nuxt imports them for the template
  app.component('VIcon', { render: () => null })
  app.component('NuxtLink', { render: () => null })
  return renderToString(app)
}

test('an item is called not traded only once the catalogue is there to say so', async () => {
  const waiting = await render({ allItems: [], requested: true })
  assert.match(waiting, /aria-busy="true"/)
  assert.doesNotMatch(waiting, new RegExp(NOT_TRADED))

  const failed = await render({ allItems: [], requested: false })
  assert.doesNotMatch(failed, /aria-busy/)
  assert.doesNotMatch(failed, new RegExp(NOT_TRADED))

  assert.match(await render({ allItems: [{ ...row, item_name: 'Other', url_name: 'other' }], requested: false }), new RegExp(NOT_TRADED))
  const traded = await render({ allItems: [row], requested: true })
  assert.doesNotMatch(traded, new RegExp(`${NOT_TRADED}|aria-busy`))
  assert.match(traded, /9p/)
})

test('an item nobody is selling has no lowest listing, instead of one at 0p', async () => {
  const html = await render({ allItems: [{ ...row, market: { buy: 5, sell: 0, avg_price: 0, volume: 0 } }], requested: true })
  assert.match(html, /5p/)
  assert.doesNotMatch(html, />0p/)
  assert.equal(html.match(/>—</g).length, 3)
})

test('the title is in the visitor language before the catalogue arrives', async () => {
  assert.match(await render({ allItems: [], requested: true }), /<h2[^>]*>Continuidad<\/h2>/)
})

test('every open asks for prices, also for the item opened last', async () => {
  let asked = 0
  const dialog = await loadDialog({ allItems: [], requested: false, requestCatalogue: () => { asked++ } })
  const node = () => ({})
  const { createApp } = vue.createRenderer({
    insert: () => {}, remove: () => {}, createElement: node, createText: node, createComment: node,
    setText: () => {}, setElementText: () => {}, patchProp: () => {}, parentNode: () => null, nextSibling: () => null,
  })
  const headless = { ...dialog, ssrRender: undefined, render: () => null }
  const props = vue.reactive({ modelValue: false, itemName: 'Continuity' })
  createApp({ render: () => vue.h(headless, props) }).mount({})
  for (const open of [true, false, true]) {
    props.modelValue = open
    await new Promise(setImmediate)
  }
  assert.equal(asked, 2)
})

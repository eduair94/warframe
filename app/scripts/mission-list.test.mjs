import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as vue from 'vue'
import * as renderer from 'vue/server-renderer'
import { loadSsrComponent } from './helpers/ssr-component.mjs'

const rows = [{ slug: 'mercury-apollodorus', planet: 'Mercury', location: 'Apollodorus', gameMode: 'Survival', bestValue: 3 }]
async function hub({ list, search = '', slug, keys = [] }) {
  const answers = { missions: { rows: list } }
  const page = await loadSsrComponent(new URL('../app/pages/mission/[[slug]].vue', import.meta.url), {
    ref: vue.ref, computed: vue.computed, watch: vue.watch, onMounted: () => {}, onBeforeRouteLeave: () => {},
    useI18n: () => ({ t: (key, params) => key + (params?.q ? ':' + params.q : ''), locale: vue.ref('en') }),
    useRoute: () => ({ params: { slug }, path: '/mission' }), useLocalePath: () => path => path, useApiBase: () => '',
    useLocalizedName: () => ({ localName: (_, __, name) => name }), useItemThumb: () => ({ itemThumb: () => '' }),
    useAnalytics: () => ({ trackAction() {} }), useState: (key, init) => vue.ref(key === 'mission-search' ? search : init()),
    useAsyncData: async (given) => {
      const key = vue.toValue(given)
      keys.push(key)
      return { data: vue.ref(answers[key] ?? null), error: vue.ref(null), status: vue.ref('success'), refresh() {} }
    },
    useSeoPage: () => {}, useHead: () => {}, resolveSeo: () => ({ title: 'hub' }),
    fmtPlat: String, priceOrDash: String, prettifySlug: String, useRequestEvent: () => null,
  }, { vuetify: { useDisplay: () => ({ mobile: vue.ref(false) }) }, '~/utils/market-fetch': {}, '~/data/missionNotes': {} })
  const app = vue.createSSRApp({ render: () => vue.h(vue.Suspense, null, { default: () => vue.h(page) }) })
  Object.assign(app.config.globalProperties, { fmtPlat: String, priceOrDash: String })
  const slot = tag => ({ setup: (_, { slots }) => () => vue.h(tag, slots.default?.()) })
  app.component('VBtn', slot('button'))
  app.component('NuxtLink', slot('a'))
  app.component('ClientOnly', slot('div'))
  for (const name of ['VTextField', 'VPagination', 'SeoFallbackTable', 'DropLocationsDialog']) app.component(name, { render: () => null })
  return renderer.renderToString(app)
}

test('the mission list says why it is empty', async () => {
  const full = await hub({ list: rows })
  assert.match(full, /Apollodorus/)
  assert.doesNotMatch(full, /an-empty/)
  const none = await hub({ list: rows, search: ' zzz ' })
  assert.match(none, /mission\.noMatch:zzz</)
  assert.doesNotMatch(none, /<table/)
  const failed = await hub({ list: [] })
  assert.match(failed, /role="alert"[^>]*>marketFreshness\.loadError/)
  assert.match(failed, /<button[^>]*>assistant\.retry/)
})

test('a mission opened directly does not leave an empty list for the catalogue', async () => {
  const list = []
  await hub({ list: rows, keys: list })
  assert.ok(list.includes('missions'))
  const detail = []
  await hub({ list: rows, slug: 'mercury-apollodorus', keys: detail })
  assert.ok(detail.length)
  assert.ok(!detail.includes('missions'), 'Nuxt would take the stored answer and never load the list')
})

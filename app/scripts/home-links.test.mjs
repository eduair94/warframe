import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { compileScript, compileTemplate, parse } from '@vue/compiler-sfc'
import { parse as parseHtml } from '@vue/compiler-dom'
import * as vue from 'vue'
import * as renderer from 'vue/server-renderer'
import { RouterLink } from 'vue-router'
import * as vuetify from 'vuetify/dist/vuetify.js'
import { createVueI18nAdapter } from 'vuetify/locale/adapters/vue-i18n'
import { en as vuetifyEnglish } from 'vuetify/locale'
import { createI18n, useI18n } from 'vue-i18n'
import * as relativeTime from '../app/utils/relative-time.ts'
import { compareSpread, spreadOf } from '../app/utils/marketLookup.ts'
import { FIRST_ROWS, mostTraded, openingItems, popularPrimeSets, sameRows } from '../app/utils/first-rows.ts'
import { loadSsrComponent } from './helpers/ssr-component.mjs'
import { compile, declarations, locales, createLocalizedRouting } from './helpers/locale-routing.mjs'

const page = parse(await readFile(new URL('../app/pages/index.vue', import.meta.url), 'utf8')).descriptor
const elements = node => [node, ...(node.children ?? []).flatMap(elements)]
const buttons = elements(parseHtml(page.template.content)).filter(node => node.tag === 'NuxtLink'
  && node.props.some(prop => prop.type === 6 && prop.name === 'class' && prop.value.content.split(' ').includes('v-btn'))
  && node.props.some(prop => prop.type === 7 && prop.name === 'bind' && prop.arg?.content === 'to'))
assert.equal(buttons.length, 2)
const source = '<div>' + buttons.map(node => node.loc.source.slice(0, node.loc.source.indexOf('>') + 1) + 'Link</NuxtLink>').join('') + '</div>'
const compiled = compileTemplate({ source, filename: 'index.vue', id: 'home-links', ssr: true, ssrCssVars: [] })
assert.deepEqual(compiled.errors, [])
const context = { exports: {}, require: name => {
  assert.ok(['vue', 'vue/server-renderer'].includes(name))
  return name === 'vue' ? vue : renderer
} }
runInNewContext(compile(compiled.code), context)
const fixtures = [
  { item_name: 'Nami Skyla Prime Set', url_name: 'nami_skyla_prime_set', tags: [], path: '/set/' },
  { item_name: 'Lith C7 Relic', url_name: 'lith_c7_relic', tags: ['relic'], path: '/relic/' },
  { item_name: 'Nami Skyla Prime Blade', url_name: 'nami_skyla_prime_blade', tags: [], path: null },
]

for (const locale of locales) {
  test(`${locale}: homepage set and relic buttons preserve language and exclude ordinary components`, async () => {
    const { router, localePath } = await createLocalizedRouting(locale, ['/', '/set/:set?', '/relic/:relic?'])
    for (const item of fixtures) {
      const app = vue.createSSRApp({ ssrRender: context.exports.ssrRender, setup: () => ({ item, localePath, trackAction: () => {} }) })
      app.use(router)
      app.component('NuxtLink', RouterLink)
      const html = await renderer.renderToString(app)
      const anchors = elements(parseHtml(html)).filter(node => node.tag === 'a')
      assert.equal(anchors.length, item.path ? 1 : 0)
      if (item.path) {
        const href = anchors[0].props.find(prop => prop.name === 'href').value.content
        assert.equal(href, (locale === 'en' ? '' : '/' + locale) + item.path + item.url_name)
        await router.push(href)
        assert.equal(router.currentRoute.value.params[item.path.slice(1, -1)], item.url_name)
      }
    }
  })
}

// Run actual setup and table slots before onMounted. The bundled Vuetify entry
// lets Node render the real sort, pagination and search controls without a CSS loader.
const home = compile(compileScript(page, {
  id: 'home-ssr', inlineTemplate: true, templateOptions: { ssr: true, ssrCssVars: [] },
}).content.replaceAll('import.meta.client', 'false'))
const attribute = (node, name) => node.props.find(p => p.name === name)?.value?.content
const text = node => node.type === 2 ? node.content : (node.children ?? []).map(text).join('')
const catalogue = [
  ...Array.from({ length: 49 }, (_, i) => ({ item_name: 'Part ' + i, url_name: 'part_' + i, tags: [] })),
  ...fixtures,
].map((item, index) => ({ ...item, thumb: 'part.png', market: { volume: index + 1, buy: 11.25, sell: 17.5, diff: 6.25 } }))
// Nobody buys the best seller: the API then writes the whole price as the difference.
catalogue.at(-1).market = { volume: 99, buy: 0, sell: 17.5, diff: 17.5 }
const marketHref = item => 'https://warframe.market/items/' + item.url_name

let rendered = []
let given = []
const storeOf = state => () => ({ allItems: [], failed: false, requested: false, requestCatalogue() {}, ...state })
const emptyList = state => loadSsrComponent(new URL('../app/components/CatalogueEmpty.vue', import.meta.url), {
  useItemsStore: storeOf(state), useI18n: () => ({ t: key => key }),
})

async function renderHome(q = '', store = { allItems: catalogue }) {
  const { router, localePath, localeRef } = await createLocalizedRouting('es', [
    '/', '/set/:set?', '/relic/:relic?', '/comparison', '/relics-value', '/guides', '/portfolio',
  ])
  if (q) await router.push({ path: '/es', query: { q } })
  const imports = {
    vue, 'vue/server-renderer': renderer, vuetify, 'vuetify/components': vuetify.components,
    '~/utils/market-fetch': {}, '~/utils/relative-time': relativeTime,
  }
  const scope = {
    exports: {}, require: name => { assert.ok(imports[name], name); return imports[name] },
    FIRST_ROWS, popularPrimeSets, compareSpread, spreadOf, mostTraded: (items, count) => rendered = mostTraded(given = items, count), shallowRef: vue.shallowRef, onNuxtReady: () => {}, useReturnFocus: () => {}, useApiBase: () => '', useAnalytics: () => ({}), useState: (_, init) => vue.ref(init()),
    useRoute: () => router.currentRoute.value, useLocalePath: () => localePath,
    useI18n: () => ({ t: key => key, locale: localeRef }), useItemTag: () => ({ tagName: tag => tag }),
    useLocalizedName: () => ({ localItemName: item => item.item_name.replace('Lith C7 Relic', 'Reliquia Lith C7') }),
    useItemsStore: () => store, useUserData: () => ({ watchlist: vue.ref({}) }),
  }
  runInNewContext(home, scope)
  const app = vue.createSSRApp(scope.exports.default)
  app.config.globalProperties.spreadOf = spreadOf
  app.use(router)
  // The texts of Vuetify go through vue-i18n, as on the site: its own reader fills in placeholders that this one does not.
  const i18n = createI18n({ legacy: false, locale: 'en', messages: { en: { $vuetify: vuetifyEnglish } } })
  app.use(i18n)
  app.use(vuetify.createVuetify({
    ssr: true, components: vuetify.components, directives: vuetify.directives,
    locale: { adapter: createVueI18nAdapter({ i18n, useI18n }) },
  }))
  app.component('NuxtLink', RouterLink)
  app.component('CatalogueEmpty', await emptyList(store))
  for (const name of ['MarketWatchButton', 'LastTransactionCell', 'ItemComparison', 'DropLocationsDialog',
    'OrderBookDialog', 'PriceHistoryChart', 'TradeMessageButtons', 'GitHubButton', 'SiteReviews']) {
    app.component(name, { render: () => null })
  }
  const nodes = elements(parseHtml(await renderer.renderToString(app)))
  const tags = tag => nodes.filter(node => node.tag === tag)
  assert.equal(tags('table').length, 1)
  // The saved count comes from local storage after mount. The toolbar
  // must already reserve its button, with no action until items exist.
  const watch = tags('button').find(node => attribute(node, 'class')?.split(' ').includes('watch-filter'))
  assert.ok(watch?.props.some(prop => prop.name === 'disabled'))
  const forms = tags('form').filter(node => text(node).includes('home.filters.search'))
  assert.equal(forms.length, 1)
  assert.ok(elements(forms[0]).some(node => node.tag === 'input' && (attribute(node, 'value') || '') === q))
  const links = tags('a').filter(node => attribute(node, 'href')?.startsWith('https://warframe.market/items/'))
  return { tags, links, hrefs: links.map(link => attribute(link, 'href')) }
}

test('the homepage serves one searchable table with 50 localized rows ordered by descending volume', async () => {
  const template = elements(parseHtml(page.template.content))
  assert.ok(!template.some(node => ['client-only', 'ClientOnly', 'SeoFallbackTable'].includes(node.tag)))
  const result = await renderHome()
  assert.deepEqual(result.hrefs, catalogue.slice(-50).reverse().map(marketHref))
  // A slot for each cell brings back a component for each one: 650 of them, most of the wait of a phone.
  assert.doesNotMatch(page.template.content, /#item\.(?:data-table-select|item_name|market|tags)/)
  // With all the rows, Vuetify stopped the server for seconds on every render of this page.
  assert.equal(rendered.length, 50)
  assert.equal(text(result.links[1]).trim(), 'Reliquia Lith C7')
  const internal = result.tags('a').map(anchor => attribute(anchor, 'href'))
  assert.ok(internal.includes('/es/relic/lith_c7_relic'))
  assert.ok(internal.includes('/es/set/nami_skyla_prime_set'))
  const cells = result.tags('td').map(cell => text(cell).trim())
  assert.equal(cells.filter(value => value === '11.25').length, 49)
  assert.equal(cells.filter(value => value === '6.25').length, 49)
  assert.equal(cells.filter(value => value === '17.5').length, 50)
})

test('the first render explains the market, offers a real popular set and keeps mobile price labels', async () => {
  const { tags } = await renderHome()
  assert.equal(tags('h1').length, 1)
  assert.equal(text(tags('h1')[0]).trim(), 'home.landing.title')
  assert.ok(tags('p').some(node => text(node).trim() === 'home.landing.intro'))
  assert.ok(tags('input').some(node => attribute(node, 'placeholder') === 'home.landing.placeholder'))
  const image = tags('img').find(node => attribute(node, 'fetchpriority') === 'high')
  assert.equal(attribute(image, 'src'), '/img/market-void.webp')
  assert.ok(tags('button').some(node => text(node).trim() === 'Nami Skyla Prime'))
  const labels = new Map(tags('td').map(node => [attribute(node, 'data-col'), attribute(node, 'data-label')]))
  assert.equal(labels.get('market.buy'), 'home.landing.buy')
  assert.equal(labels.get('market.sell'), 'home.landing.sell')
  assert.equal(labels.get('market.volume'), 'home.landing.volume')
  const filters = tags('button').find(node => attribute(node, 'aria-controls') === 'market-advanced')
  assert.equal(attribute(filters, 'aria-expanded'), 'false')
})

test('rows somebody marked or opened are still the rows of the table after a refresh of the prices', async () => {
  // The watcher of the page itself, with a table that holds one marked and one open row.
  const watcher = page.scriptSetup.content.match(/watch\(allItems, [\s\S]*?\n\}\)/)[0]
  const old = ['ash', 'gone'].map(url_name => ({ url_name, sell: 1 }))
  const fresh = ['loki', 'ash'].map(url_name => ({ url_name, sell: 2 }))
  const allItems = vue.shallowRef(old)
  const selectedItems = vue.shallowRef([...old])
  const expandedRows = vue.shallowRef([old[0]])
  runInNewContext(compile(watcher), { exports: {}, watch: vue.watch, allItems, selectedItems, expandedRows, sameRows })
  allItems.value = fresh
  await vue.nextTick()
  assert.equal(selectedItems.value[0], fresh[1])
  assert.equal(selectedItems.value[1], old[1], 'an item that left the market stays in the comparison')
  assert.equal(expandedRows.value[0], fresh[1])
})

test('with only its first rows the home shows the same page, and counts the whole market', async () => {
  const whole = await renderHome()
  const opening = { items: openingItems(catalogue), total: 4005 }
  const first = await renderHome('', { allItems: [], opening })
  assert.deepEqual(first.hrefs, whole.hrefs)
  const buttons = page => page.tags('button').map(node => text(node).trim())
  assert.deepEqual(buttons(first), buttons(whole))
  const says = (page, count) => page.tags('div').some(node => text(node).trim() === count)
  assert.ok(says(first, '1-50 of 4005'))
  assert.ok(!first.tags('p').some(node => text(node) === 'nothing matches'))
  // The rest did not arrive: the rows stay, the count stays true, and the page says so.
  const failed = await renderHome('', { allItems: [], opening, failed: true })
  assert.deepEqual(failed.hrefs, whole.hrefs)
  assert.ok(says(failed, '1-50 of 4005'))
  assert.equal(failed.tags('p').filter(node => attribute(node, 'role') === 'alert').length, 1)
  // A search among the first rows would answer for the whole market.
  const searched = await renderHome('part', { allItems: [], opening })
  assert.deepEqual(searched.hrefs, [])
  assert.ok(searched.tags('p').some(node => text(node) === 'marketFreshness.loading'))
})

test('initial homepage searches filter SSR rows by localized or English names, including no matches', async () => {
  assert.deepEqual((await renderHome('reliquia')).hrefs, [marketHref(fixtures[1])])
  assert.deepEqual((await renderHome('Relic')).hrefs, [marketHref(fixtures[1])])
  // Sorting the whole market through deep proxies takes four times as long, on the visitor's phone.
  assert.equal(vue.isReactive(given), false)
  const empty = await renderHome('unlisted')
  assert.deepEqual(empty.hrefs, [])
  assert.ok(empty.tags('p').some(node => text(node) === 'portfolio.noMatches'))
})

test('an empty list says why: prices on their way, prices that did not arrive, or filters that match nothing', async () => {
  const say = async state => {
    const list = await emptyList(state)
    const app = vue.createSSRApp({ render: () => vue.h(list, null, { default: () => 'nothing matches' }) })
    app.component('VBtn', { setup: (_, { slots }) => () => vue.h('button', slots.default()) })
    return renderer.renderToString(app)
  }
  assert.match(await say({ allItems: catalogue }), /nothing matches/)
  assert.match(await say({}), /role="status"[^>]*>marketFreshness\.loading/)
  const failed = await say({ failed: true })
  assert.match(failed, /role="alert"[^>]*>marketFreshness\.loadError/)
  assert.match(failed, /<button[^>]*>assistant\.retry/)
  assert.doesNotMatch(failed, /nothing matches/)
})

const homeSource = page.scriptSetup.content

test('items without a price come last, whichever way the market is sorted', () => {
  const sortBy = vue.ref([{ key: 'market.buy', order: 'asc' }])
  const scope = { exports: {}, compareSpread, sortBy }
  runInNewContext(compile(declarations(homeSource, ['orderOf', 'byPrice'])) + '\nexports.byPrice = byPrice;', scope)
  const compare = scope.exports.byPrice('market.buy')
  // Vuetify swaps the two values when the order is descending.
  const sorted = () => [0, 30, null, 5].sort((a, b) => (sortBy.value[0].order === 'desc' ? compare(b, a) : compare(a, b)))
  assert.deepEqual(sorted().slice(0, 2), [5, 30])
  sortBy.value[0].order = 'desc'
  assert.deepEqual(sorted().slice(0, 2), [30, 5])
})

test('the comparison dialog sorts prices in its own order, not in the one of the market', async () => {
  const home = { exports: {}, compareSpread, sortBy: vue.ref([{ key: 'market.volume', order: 'desc' }]) }
  runInNewContext(compile(declarations(homeSource, ['orderOf', 'byPrice'])) + '\nexports.byPrice = byPrice;', home)
  const dialog = parse(await readFile(new URL('../app/components/ItemComparison.vue', import.meta.url), 'utf8')).descriptor.scriptSetup.content
  const sortBy = vue.ref([{ key: 'market.buy', order: 'desc' }])
  const scope = { exports: {}, sortBy }
  runInNewContext(compile(declarations(dialog, ['inThisOrder'])) + '\nexports.header = inThisOrder;', scope)
  const { sort } = scope.exports.header({ key: 'market.buy', sort: home.exports.byPrice('market.buy') })
  assert.deepEqual([0, 5, null, 30, 5].sort((a, b) => sort(b, a)).slice(0, 3), [30, 5, 5])
  sortBy.value = [{ key: 'market.buy', order: 'asc' }]
  assert.deepEqual([0, 5, null, 30, 5].sort(sort).slice(0, 3), [5, 5, 30])
})

test('a new filter shows its first page, a tag added in place included', async () => {
  const line = homeSource.split('\n').find(text => text.startsWith('watch([search, selection'))
  const names = ['search', 'selection', 'min_volume', 'includedTags', 'excludedTags', 'tagLogic', 'watchedOnly']
  const refs = Object.fromEntries(names.map(name => [name, vue.ref(name.endsWith('Tags') ? [] : '')]))
  const marketPage = vue.ref(4)
  runInNewContext(line, { ...refs, marketPage, watch: vue.watch })
  refs.includedTags.value.push('prime')
  await vue.nextTick()
  assert.equal(marketPage.value, 1)
})

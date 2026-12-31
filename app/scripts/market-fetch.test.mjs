import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { readdir, readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { ofetch } from 'ofetch'
import ts from 'typescript'
import { parse } from '@vue/compiler-sfc'
import { computed, reactive, shallowRef, ref, watch } from 'vue'
import { catalogueAddress, opensWithFirstRows, shipsWholeCatalogue, packCatalogue, unpackCatalogue, routeNeedsCatalogue, routeNeedsItemNames } from '../app/utils/catalogue.ts'
import { packAnalytics } from '../app/utils/analytics-rows.ts'
import { mostTraded, openingItems, popularPrimeSets } from '../app/utils/first-rows.ts'
import { freshnessAt } from '../app/utils/market-freshness.ts'
import { fetchMarketData } from '../app/utils/market-fetch.ts'

afterEach(() => { delete globalThis.window; delete globalThis.$fetch })

function useFetchAdapter(respond = () => ({ price: 24 })) {
  const requests = []
  globalThis.$fetch = ofetch.create({}, {
    fetch: async (input, options) => {
      const request = new Request(input, options)
      requests.push(request)
      const response = respond(request, requests.length)
      return response instanceof Response ? response : Response.json(response)
    },
  })
  return requests
}

test('browser market reads revalidate a locally fresh four-hour response through the ofetch adapter', async () => {
  globalThis.window = {}
  // Model the observed HTTP-cache boundary: a default request may return a
  // still-fresh old price; no-cache must validate it against the network.
  const requests = useFetchAdapter((request) => ({ price: request.cache === 'default' ? 11 : 24 }))
  const url = 'https://warframe.digitalshopuy.com/market_analytics'
  assert.equal((await $fetch(url)).price, 11)
  assert.equal((await fetchMarketData(url)).price, 24)
  assert.equal(requests[1].cache, 'no-cache')
  assert.equal(requests[1].url, url)
  assert.equal(requests[1].headers.has('cache-control'), false)
  assert.equal(requests[1].headers.has('pragma'), false)
  await fetchMarketData(url, { cache: undefined })
  assert.equal(requests[2].cache, 'no-cache')
})

test('SSR keeps the internal origin and the existing request cache policy', async () => {
  const requests = useFetchAdapter()
  const url = 'http://127.0.0.1:3529/?schema=rank-prices-v1'
  assert.deepEqual(await fetchMarketData(url), { price: 24 })
  assert.equal(requests[0].cache, 'default')
  assert.equal(requests[0].url, url)
  await fetchMarketData(url, { cache: 'reload' })
  assert.equal(requests[1].cache, 'reload')
})

test('browser reads preserve retries, hooks and query options without mutating callers', async () => {
  globalThis.window = {}
  const requests = useFetchAdapter((request, attempt) => attempt === 1
    ? new Response('unavailable', { status: 503 })
    : { price: 24 })
  let responses = 0
  const query = Object.freeze({ rank: 10 })
  const options = Object.freeze({ retry: 1, retryDelay: 1, timeout: 1000, query, onResponse: () => { responses++ } })
  assert.deepEqual(await fetchMarketData('https://warframe.digitalshopuy.com/orders/mod', options), { price: 24 })
  assert.equal(requests.length, 2)
  assert.equal(responses, 2)
  assert.ok(requests.every((request) => request.cache === 'no-cache'))
  assert.ok(requests.every((request) => request.url === 'https://warframe.digitalshopuy.com/orders/mod?rank=10'))
  assert.equal(Object.hasOwn(options, 'cache'), false)
})

test('explicit stronger caller cache policies remain intact', async () => {
  globalThis.window = {}
  const requests = useFetchAdapter()
  for (const cache of ['no-store', 'reload']) {
    await fetchMarketData('https://warframe.digitalshopuy.com/', { cache })
  }
  assert.deepEqual(requests.map((request) => request.cache), ['no-store', 'reload'])
})

async function loadAsyncDataHandler(relativePath, key, extra) {
  const source = await readFile(new URL(relativePath, import.meta.url), 'utf8')
  const script = relativePath.endsWith('.vue') ? parse(source).descriptor.scriptSetup.content : source
  const file = ts.createSourceFile(relativePath, script, ts.ScriptTarget.Latest, true)
  let handler
  const visit = (node) => {
    if (ts.isCallExpression(node) && node.expression.getText(file) === 'useAsyncData'
      && (node.arguments[0].text === key)) handler = node.arguments[1]
    ts.forEachChild(node, visit)
  }
  visit(file)
  assert.ok(handler, `${relativePath}: ${key} loader exists`)
  const compiled = ts.transpileModule(`exports.load = ${handler.getText(file)}`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText
  const context = {
    exports: {}, fetchMarketData, $fetch,
    base: 'https://warframe.digitalshopuy.com',
    catalogueUrl: 'https://warframe.digitalshopuy.com/?schema=rank-prices-v1',
    needsCatalogue: true, CATALOGUE_FETCH: { retry: 2, retryDelay: 400, timeout: 25000 },
    packCatalogue: (rows) => rows, packAnalytics: (rows) => rows, fields: [], keep: undefined, firstRowsOnly: false, wholeInside: true, whole: undefined, ...extra,
  }
  runInNewContext(compiled, context)
  return context.exports.load
}

test('actual catalogue bootstrap and every analytics page loader pass revalidation to fetch', async () => {
  globalThis.window = {}
  const requests = useFetchAdapter(() => [{ price: 24 }])
  const pages = [
    ['../app/app.vue', 'app-items'],
    // The loader of /movers, /timing, /volatility, /vault-spikes and /vaulted-worth: each names its own `key`.
    ['../app/composables/useMarketAnalytics.ts', 'key'],
    ['../app/pages/portfolio.vue', 'portfolio-market-analytics'],
    ['../app/pages/vault.vue', 'vault-market-analytics'],
  ]
  for (const [path, key] of pages) {
    const load = await loadAsyncDataHandler(path, key)
    await load()
    assert.equal(requests.at(-1).cache, 'no-cache', `${path} reaches fetch with revalidation`)
  }
  assert.equal(requests.length, pages.length)
})

test('the initial market table receives maxRank, including zero, without padding unranked or breaking v1 rows', () => {
  const base = { item_name: 'Example', tags: ['mod'], market: { sell: 5 } }
  const packed = packCatalogue([{ ...base, maxRank: 10 }, { ...base, maxRank: 0 }, base])
  assert.equal(packed.v, 2)
  assert.equal(packed.rows[2].length, 17)
  const [ranked, zero, unranked] = unpackCatalogue(JSON.parse(JSON.stringify(packed)))
  assert.equal(ranked.maxRank, 10)
  assert.equal(zero.maxRank, 0)
  assert.equal(Object.hasOwn(unranked, 'maxRank'), false)
  const old = unpackCatalogue({ v: 1, tags: packed.tags, rows: [packed.rows[0].slice(0, 17)] })
  assert.equal(old[0].market.sell, 5)
  assert.equal(Object.hasOwn(old[0], 'maxRank'), false)
})

// Run the app's actual setup with Vue's reactive route and controllable browser
// events. A click and Back/Forward both change the route through the router.
async function mountCatalogue(name, initial = [], { summary, translations, ready = fn => fn() } = {}) {
  const source = await readFile(new URL('../app/app.vue', import.meta.url), 'utf8')
  const script = parse(source).descriptor.scriptSetup.content.replaceAll('import.meta.server', 'false')
  const compiled = ts.transpileModule(script, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
  }).outputText
  // As in Nuxt: every field reads one ref, replaced on each move.
  const current = shallowRef({ name, params: {}, query: {} })
  const route = Object.defineProperties({}, Object.fromEntries(['name', 'params', 'query'].map(key => [key, { get: () => current.value[key] }])))
  const store = reactive({ allItems: [], requested: false, opening: null,
    setItems(rows) { this.allItems = rows; this.opening = null }, setOpening(items, rest) { this.opening = { ...rest, items } } })
  const pending = []
  const actions = []
  const scopes = []
  const events = {}
  let now = Date.parse('2026-01-01T00:00:00Z')
  const document = {
    hidden: false,
    getElementById: () => null,
    addEventListener: (event, fn) => { events[event] = fn },
  }
  await runInNewContext(`(async () => { ${compiled} })()`, {
    exports: {}, computed, watch, document, routeNeedsCatalogue, routeNeedsItemNames, unpackCatalogue, packCatalogue, catalogueAddress,
    require: (id) => {
      assert.equal(id, '~/utils/market-fetch')
      return { fetchMarketData: () => new Promise(resolve => pending.push(resolve)) }
    },
    useApiBase: () => 'https://example.test', useSiteOrigin: () => 'https://example.test',
    useItemsStore: () => store, useRoute: () => route, useI18n: () => ({ locale: ref('es') }),
    useAnalytics: () => ({ trackAction: action => actions.push(action) }), useHead: () => {},
    useTranslationsStore: () => translations ?? { ensureScope: (...args) => scopes.push(args) },
    useAsyncData: () => ({ data: ref({ ...packCatalogue(initial), summary }) }), opensWithFirstRows, shipsWholeCatalogue, onNuxtReady: ready,
    Date: class extends Date { static now() { return now } },
    useMarketClock: () => { events.clock = true },
    setInterval: fn => { events.poll = fn }, onMounted: fn => fn(), onBeforeUnmount: () => {},
  })
  return {
    pending, store, actions, scopes, events, document,
    advance(ms) { now += ms },
    async navigate(next, params = {}, query = {}) { current.value = { name: next, params, query }; await new Promise(setImmediate) },
    async answer(rows) { pending.shift()(rows); await new Promise(setImmediate) },
  }
}

test('reading a guide or tool never polls the market, and returning to prices refreshes once', async () => {
  const f = await mountCatalogue('guides-forma___es')
  for (const page of ['guides___es', 'faq___es', 'creators___es', 'circuit___es', 'tools-slug___es']) {
    await f.navigate(page)
    f.advance(120_000)
    f.events.poll()
    f.events.visibilitychange()
  }
  assert.equal(f.pending.length, 0)
  assert.equal(f.scopes.length, 0)
  await f.navigate('index___es')
  assert.deepEqual(f.scopes, [['items', 'es']])
  await f.navigate('guides___es')
  await f.navigate('index___es')
  assert.equal(f.pending.length, 1, 'history navigation shares the in-flight request')
  await f.answer([{ item_name: 'Example' }])
  assert.equal(f.store.allItems[0].item_name, 'Example')
  await f.navigate('guides___es')
  f.advance(120_000)
  f.events.poll()
  f.events.visibilitychange()
  assert.equal(f.pending.length, 0, 'previously filled store does not resume polling on guides')
  await f.navigate('index___es')
  assert.equal(f.pending.length, 1, 'returning to the market catches up')
  await f.answer([])
  assert.equal(f.store.allItems.length, 1, 'an empty response keeps the last good data')
  f.advance(120_000)
  f.document.hidden = true
  f.events.poll()
  assert.equal(f.pending.length, 0)
  f.document.hidden = false
  f.events.visibilitychange()
  assert.equal(f.pending.length, 1)
  await f.answer([])
})

const market = Array.from({ length: 300 }, (_, i) => ({ item_name: `Part ${i}`, url_name: `part_${i}`, tags: [], market: { volume: i, sell: 5 } }))
for (const [at, name] of [[3, 'Ash Prime Set'], [1, 'Loki Prime Set'], [2, 'Nova Prime Set'], [0, 'Dead Prime Set']]) market[at].item_name = name

test('the home carries only what it opens with, in the order of the catalogue', async () => {
  const opening = openingItems(market)
  assert.equal(opening.length, 53)
  assert.deepEqual(mostTraded(opening, 50), mostTraded(market, 50))
  assert.deepEqual(popularPrimeSets(opening), popularPrimeSets(market))
  assert.deepEqual(popularPrimeSets(market).map(item => item.item_name), ['Ash Prime Set', 'Nova Prime Set', 'Loki Prime Set'])
  assert.deepEqual(opening, market.filter(item => opening.includes(item)))
  // A search has to look at the whole market on the server.
  assert.deepEqual([['index___es'], ['index___es', { q: 'ash' }], ['live___es'], [undefined]].map(args => opensWithFirstRows(...args)), [true, false, false, false])
  globalThis.window = {}
  useFetchAdapter(() => market)
  const load = await loadAsyncDataHandler('../app/app.vue', 'app-items', { firstRowsOnly: true, wholeInside: false, openingItems, packCatalogue, catalogueFreshness: list => ({ status: 'seen ' + list.length }) })
  const sent = await load()
  assert.deepEqual([sent.rows.length, sent.summary.total, sent.summary.freshness.status], [53, 300, 'seen 300'])
})

test('the document of the home has the names of its rows, not the whole dictionary', async () => {
  const source = await readFile(new URL('../app/plugins/pinia-payload-trim.server.ts', import.meta.url), 'utf8')
  const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText
  const trim = (pinia, data) => {
    const nuxtApp = { payload: { pinia, data } }
    runInNewContext(code, { exports: {}, defineNuxtPlugin: plugin => plugin.hooks['app:rendered'](), useNuxtApp: () => nuxtApp })
    return JSON.parse(JSON.stringify(nuxtApp.payload.pinia))
  }
  const maps = { 'items:es': { ash: 'Ceniza', loki: 'Loqui' }, 'weapons:es': { braton: 'Fusil' } }
  const loaded = { 'items:es': true, 'weapons:es': true }
  const rows = [{ url_name: 'ash' }, { url_name: 'new' }]
  const first = trim({ items: { items: [], opening: { total: 300, items: rows } }, translations: { maps, loaded } })
  assert.deepEqual(first.items, { items: [], opening: null })
  assert.deepEqual(first.translations, { maps: { 'items:es': { ash: 'Ceniza' }, 'weapons:es': { braton: 'Fusil' } }, loaded: { 'weapons:es': true } })
  assert.deepEqual(trim({ items: { items: rows, opening: null }, translations: { maps, loaded } }), { items: { items: [], opening: null }, translations: { maps, loaded } })

  // A page with rows of its own: the names are those of its answers, nested, or packed by packAnalytics.
  const big = { 'items:es': Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`item_${i}`, `Objeto ${i}`])) }
  const own = data => trim({ items: { items: [], opening: { total: 300, items: [] } }, translations: { maps: big, loaded: { 'items:es': true } } }, data).translations
  const relics = { 'app-items': packCatalogue([]), ev: { relics: [{ url_name: 'item_1', rewards: [{ url_name: 'item_2' }, null, { url_name: 'gone' }] }] } }
  assert.deepEqual(own(relics), { maps: { 'items:es': { item_1: 'Objeto 1', item_2: 'Objeto 2' } }, loaded: {} })
  const analytics = count => ({ a: packAnalytics({ items: Array.from({ length: count }, (_, i) => ({ url_name: `item_${i}`, tags: [] })) }, ['tags', 'url_name']) })
  assert.deepEqual(own(analytics(1)), { maps: { 'items:es': { item_0: 'Objeto 0' } }, loaded: {} })
  assert.deepEqual(own(analytics(9)), { maps: big, loaded: { 'items:es': true } }, 'most of the market: the dictionary travels whole, once')
})

test('a page ships without the catalogue, and the browser brings it once the page is up', async () => {
  globalThis.window = {}
  useFetchAdapter(() => market)
  const load = await loadAsyncDataHandler('../app/app.vue', 'app-items', { wholeInside: false, openingItems, packCatalogue, catalogueFreshness: list => ({ status: 'seen ' + list.length }) })
  const sent = await load()
  assert.deepEqual([sent.rows.length, sent.summary.total, sent.summary.freshness.status], [0, 300, 'seen 300'])
  let idle
  const f = await mountCatalogue('comparison___es', [], { summary: sent.summary, ready: fn => { idle = fn } })
  assert.deepEqual([f.store.allItems.length, f.store.opening.items.length, f.store.opening.freshness.status], [0, 0, 'seen 300'])
  assert.deepEqual([f.pending.length, f.actions], [0, []], 'the page does not wait, and it is not an outage')
  idle()
  assert.equal(f.pending.length, 1)
  await f.answer(market)
  assert.deepEqual([f.store.allItems.length, f.store.opening], [300, null])
})

const pageFiles = (await readdir(new URL('../app/pages/', import.meta.url), { recursive: true })).filter(file => file.endsWith('.vue')).map(file => file.replaceAll('\\', '/'))
const readPage = async file => parse(await readFile(new URL('../app/pages/' + file, import.meta.url), 'utf8')).descriptor

test('only a search on the home travels with the whole market', () => {
  for (const file of pageFiles) {
    const name = file.replace('.vue', '').replace(/\/?\[\[?|\]\]?/g, '-').replace(/-$/, '')
    assert.equal(shipsWholeCatalogue(`${name}___ru`), false, name)
    assert.equal(shipsWholeCatalogue(`${name}___ru`, { q: 'ash' }), name === 'index', name)
  }
})

test('a page that reads the store shows, until the catalogue comes, what the server drew with it', async () => {
  // The server draws nothing with it: the page is of the visitor, or says that it is loading.
  const drawsNone = ['goals.vue', 'ledger.vue', 'vault.vue']
  // The home has its first rows in the document; the star chart waits for its prices (next test).
  const ownWay = ['index.vue', 'star-chart.vue']
  const readers = []
  for (const file of pageFiles) {
    const { template, scriptSetup } = await readPage(file)
    if (!/useItemsStore|allItems/.test(scriptSetup?.content ?? '')) continue
    readers.push(file)
    if (ownWay.includes(file)) continue
    const server = template.content.replace(/<client-only>[\s\S]*?<\/client-only>/g, '')
    if (drawsNone.includes(file)) {
      const drawn = server.replace(/<MarketTool[^>]*>[\s\S]*<\/template>\s*\n([\s\S]*)<\/MarketTool>/g, '')
      assert.doesNotMatch(drawn, /allItems|allSets|itemThumb/, file)
    } else assert.match(scriptSetup.content, /useOpeningView/, file)
  }
  assert.ok(readers.length > 12, readers.join())
})

test('the star chart says that it is loading until its drops and their prices are both there', async () => {
  const items = reactive({ settled: false, allItems: [] })
  let drops
  const use = await composable('useDropMap', {
    isServer: false, onMounted() {}, useItemsStore: () => items, useApiBase: () => '', dropMapCache: undefined,
    $fetch: () => new Promise((resolve) => { drops = resolve }), require: () => ({ computed, ref, reactive, shallowRef, watch }),
  })
  const map = use()
  const loaded = map.load()
  assert.equal(map.loading.value, true)
  drops({ planets: [{ planet: 'Ceres', nodes: [{ location: 'Kiste', gameMode: 'Defense', rotations: [] }] }] })
  await loaded
  assert.equal(map.loading.value, true)
  assert.deepEqual([map.planets.value.length, map.richest.value], [0, null], 'without the prices every world is worth nothing')
  items.settled = true
  assert.deepEqual([map.loading.value, map.richest.value], [false, null], 'the prices did not come')
  items.allItems = [{ item_name: 'Forma', market: {} }]
  assert.deepEqual([map.loading.value, map.richest.value.planet], [false, 'Ceres'])
})

test('a page with rows of its own draws no picture from the store before it is up', async () => {
  for (const page of ['comparison', 'forma-relics', 'movers', 'relic-farming', 'relics-value', 'riven-value', 'timing', 'vault-spikes', 'vaulted-worth', 'volatility']) {
    const { template, scriptSetup } = await readPage(page + '.vue')
    assert.match(scriptSetup.content, /await useAsyncData\(|await useMarketAnalytics\(|await useLateMarketAnalytics\(|useLateData\(|useFormaRelics\(/, page)
    assert.doesNotMatch(scriptSetup.content, /useItemsStore|allItems|useDropMap/, page)
    // Outside the parts of the browser the two renders would differ.
    const server = template.content.replace(/<client-only>[\s\S]*?<\/client-only>/g, '').replace(/<MarketTool[\s\S]*?<\/template>([\s\S]*)<\/MarketTool>/g, '')
    assert.doesNotMatch(server, /thumb/i, page)
    assert.equal(routeNeedsCatalogue(`${page}___ru`), true, `${page}: the freshness notice and the dialogs still get it`)
  }
})

/** A composable of the app, run as on the server or as in the browser. */
async function composable(name, scope) {
  const source = await readFile(new URL(`../app/composables/${name}.ts`, import.meta.url), 'utf8')
  const code = ts.transpileModule(source.replaceAll('import.meta.server', 'isServer').replaceAll('import.meta.client', '!isServer'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText
  const context = { exports: {}, computed, shallowRef, ref, ...scope }
  runInNewContext(code, context)
  return context.exports[name]
}

test('the browser opens with what the server drew, and moves on when the data is there', async () => {
  const sent = {}
  const rendered = []
  const common = { useState: (key, start) => sent[key] ??= ref(start()), useNuxtApp: () => ({ hook: (_, fn) => rendered.push(fn) }) }
  const onServer = await composable('useOpeningView', { ...common, isServer: true })
  let late
  const drawn = onServer('live', () => true, () => late.map(n => n * 2))
  // Declared after the call, as in a page.
  late = [1, 2]
  assert.deepEqual(drawn.value, [2, 4])
  rendered[0]()
  const inBrowser = await composable('useOpeningView', { ...common, isServer: false })
  const rows = shallowRef([])
  const shown = inBrowser('live', () => rows.value.length > 0, () => rows.value.map(n => n * 2))
  assert.deepEqual(shown.value, [2, 4])
  rows.value = [5]
  assert.deepEqual(shown.value, [10])
  rows.value = []
  assert.deepEqual(inBrowser('other', () => false, () => ['now']).value, ['now'], 'the server sent nothing: what there is')
})

test('late data: the server waits, a page just opened does not, a move inside the site does', async () => {
  const run = async (scope, load, options) => {
    const waits = []
    let ready
    const use = await composable('useLateData', { useNuxtApp: () => ({ isHydrating: scope.hydrating }), onNuxtReady: (fn) => { ready = fn }, onServerPrefetch: fn => waits.push(fn), ...scope })
    let calls = 0
    const late = use(async () => { calls++; return load() }, options)
    await late.arrived
    return { late, waits, ready, calls: () => calls }
  }
  const server = await run({ isServer: true }, () => [1])
  assert.deepEqual([server.late.data.value, server.late.settled.value, server.waits.length], [[1], true, 1])
  const idle = await run({ isServer: true }, () => [1], { server: false })
  assert.deepEqual([idle.calls(), idle.late.settled.value], [0, false])
  const opened = await run({ isServer: false, hydrating: true }, () => [1])
  assert.deepEqual([opened.calls(), opened.late.settled.value], [0, false])
  await opened.ready()
  assert.deepEqual([opened.late.data.value, opened.late.settled.value], [[1], true])
  const moved = await run({ isServer: false, hydrating: false }, () => [1])
  assert.deepEqual([moved.late.data.value, moved.late.failed.value], [[1], false])
  const down = await run({ isServer: false, hydrating: false }, () => { throw new Error('502') })
  assert.deepEqual([down.late.settled.value, down.late.ready.value, down.late.failed.value], [true, false, true])
  await down.late.retry()
  assert.equal(down.calls(), 2, 'the reader can ask again')
})

/** The store itself, holding what the document of the Spanish home brought, with an API that waits to be answered. */
async function openingNames() {
  const source = await readFile(new URL('../app/stores/translations.ts', import.meta.url), 'utf8')
  const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText
  const asked = []
  const scope = {
    exports: {}, require: () => ({ defineStore: (_, options) => options }), useApiBase: () => '',
    $fetch: url => new Promise((resolve, reject) => asked.push({ url, resolve, reject })),
  }
  runInNewContext(code, scope)
  const { state, actions } = scope.exports.useTranslationsStore
  return { asked, store: Object.assign(state(), actions, { maps: { 'items:es': { part_1: 'Pieza 1' } } }) }
}

test('the home brings the rest of the market by itself, and no other page takes the first rows for all of it', async () => {
  const f = await mountCatalogue('index___es', market.slice(0, 53), { summary: { total: 300 } })
  assert.deepEqual([f.store.allItems.length, f.store.opening.items.length, f.store.opening.total], [0, 53, 300])
  assert.deepEqual([f.pending.length, f.actions], [1, []])
  await f.answer([])
  assert.deepEqual([f.store.allItems.length, f.store.failed], [0, true])
  await f.navigate('live___es')
  assert.deepEqual([f.pending.length, f.store.failed], [1, false])
  await f.answer(market)
  assert.deepEqual([f.store.allItems.length, f.store.opening, f.store.failed], [300, null, false])
})

test('somebody who leaves the home before it is idle gets the market and the names all the same', async () => {
  const names = await openingNames()
  let idle
  const f = await mountCatalogue('index___es', market.slice(0, 53), { summary: { total: 300 }, translations: names.store, ready: fn => { idle = fn } })
  assert.deepEqual([f.pending.length, names.asked.length], [0, 0], 'the page does not wait for either')
  await f.navigate('guides-forma___es')
  idle()
  assert.deepEqual([f.pending.length, names.asked.length], [0, 0])
  await f.navigate('flip___es')
  assert.deepEqual([f.pending.length, names.asked.map(({ url }) => url)], [1, ['/i18n/items/es']])
})

test('names that did not arrive are asked for again, and those of the page stay meanwhile', async () => {
  const names = await openingNames()
  const f = await mountCatalogue('index___es', market.slice(0, 53), { summary: { total: 300 }, translations: names.store })
  await f.answer(market)
  names.asked[0].reject(new Error('timeout'))
  await new Promise(setImmediate)
  assert.deepEqual({ ...names.store.maps['items:es'] }, { part_1: 'Pieza 1' })
  f.advance(120_000)
  f.events.poll()
  assert.equal(names.asked.length, 2)
  names.asked[1].resolve({ map: { part_1: 'Pieza 1', part_2: 'Pieza 2' } })
  await new Promise(setImmediate)
  f.advance(120_000)
  f.events.poll()
  assert.deepEqual([Object.keys(names.store.maps['items:es']).length, names.asked.length], [2, 2])
})

test('without prices, the notice stays still during the poll and starts over on another page', async () => {
  const f = await mountCatalogue('index___es')
  await f.answer([])
  assert.equal(f.store.failed, true)
  f.advance(120_000)
  f.events.poll()
  assert.deepEqual([f.pending.length, f.store.failed], [1, true])
  await f.answer([])
  await f.navigate('live___es')
  assert.deepEqual([f.pending.length, f.store.failed], [1, false])
  await f.answer([{ item_name: 'Example' }])
  assert.equal(f.store.failed, false)
})

test('a filter written in the address is not a move: an outage is not asked about again', async () => {
  const f = await mountCatalogue('endo___es')
  await f.answer([])
  for (const q of ['a', 'ab', 'abc']) await f.navigate('endo___es', {}, { q })
  assert.deepEqual([f.pending.length, f.store.failed], [0, true])
})

test('the clock of "updated X ago" runs on every page', async () => {
  assert.equal((await mountCatalogue('set-set___es')).events.clock, true)
})

test('the freshness notice is only where the catalogue is kept fresh', async () => {
  const { template } = parse(await readFile(new URL('../app/app.vue', import.meta.url), 'utf8')).descriptor
  assert.match(template.content, /<MarketFreshnessNotice v-if="currentNeedsCatalogue" \/>/)
})

test('leaving the page of a set for the list of sets, which has the same route name, brings the catalogue', async () => {
  const f = await mountCatalogue('faq___es')
  await f.navigate('set-set___es', { set: 'ash_prime_set' })
  assert.deepEqual([f.pending.length, f.scopes], [0, [['items', 'es']]])
  await f.navigate('set-set___es')
  assert.equal(f.pending.length, 1)
  await f.answer([{ item_name: 'Example' }])
})

test('mission pages ship item names without the catalogue, and fetch prices only when a dialog asks', async () => {
  for (const [name, catalogue, names] of [
    ['mission-slug___pl', false, true], ['circuit___pl', false, false], ['baro___pl', false, true], ['baro-item___pl', false, true], ['account___pl', false, false], ['terms___en', false, false], ['portfolio___pl', true, true], ['relic-relic___pl', true, true], [undefined, true, true],
  ]) {
    assert.equal(routeNeedsCatalogue(name), catalogue, String(name))
    assert.equal(routeNeedsItemNames(name), names, String(name))
  }
  const f = await mountCatalogue('mission-slug___es')
  assert.deepEqual(f.scopes, [['items', 'es']])
  assert.deepEqual(f.actions, [], 'an intentionally empty store is not an outage')
  f.advance(120_000)
  f.events.poll()
  assert.equal(f.pending.length, 0, 'reading a mission downloads no catalogue')

  const ask = async () => { f.store.requested = true; await new Promise(setImmediate) }
  await ask()
  assert.equal(f.pending.length, 1)
  assert.equal(f.store.requested, true, 'the dialog can tell waiting from missing')
  await f.answer([])
  assert.equal(f.store.requested, false)
  await ask()
  assert.equal(f.pending.length, 1, 'a failed answer is asked for again at once')
  await f.answer([{ item_name: 'Example' }])
  await ask()
  assert.equal(f.store.requested, false)
  assert.equal(f.pending.length, 0, 'reopening the dialog within the cooldown reuses the answer')
  f.advance(120_000)
  await ask()
  assert.equal(f.pending.length, 1, 'a later dialog gets current prices')
  await f.answer([{ item_name: 'Example' }])

  await f.navigate('index___es')
  const asked = f.scopes.length
  await f.navigate('mission-slug___es')
  assert.equal(f.scopes.length, asked + 1, 'client navigation loads the names too')
  await f.navigate('index___es')
  f.advance(120_000)
  await ask()
  assert.equal(f.pending.length, 0, 'market pages already keep their catalogue fresh')
})

test('empty SSR catalogue recovers immediately and can retry on navigation during cooldown', async () => {
  const f = await mountCatalogue('index___es')
  assert.deepEqual(f.actions, ['catalogue_empty'])
  assert.equal(f.pending.length, 1)
  await f.answer([])
  await f.navigate('guides-forma___es')
  await f.navigate('index___es')
  assert.equal(f.pending.length, 1)
  await f.answer([{ item_name: 'Example' }])
  assert.equal(f.store.allItems.length, 1)
})

test('a summary of the market goes stale with the clock, as the market itself does', () => {
  const summary = { status: 'fresh', latestUpdate: '2026-01-01T00:00:00.000Z', counts: { fresh: 9, stale: 0, unknown: 0 } }
  const at = minutes => freshnessAt(summary, Date.parse(summary.latestUpdate) + minutes * 60_000).status
  assert.deepEqual([at(5), at(60), at(61)], ['fresh', 'fresh', 'stale'])
  assert.equal(freshnessAt({ ...summary, status: 'unknown', latestUpdate: null }, Date.now()).status, 'unknown')
})

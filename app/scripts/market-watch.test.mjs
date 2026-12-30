import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { afterEach, test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { compileScript, parse } from '@vue/compiler-sfc'
import { tsImport } from 'tsx/esm/api'
import * as vue from 'vue'
import { compile, createLocalizedRouting, declarations, locales } from './helpers/locale-routing.mjs'
import { onSectionWrite, STORAGE_KEYS, writeSection } from '../app/utils/userStorage.ts'
import { alertChange, hasAlert, marketDestination, replayWatchlistEdits } from '../app/utils/marketWatch.ts'

const store = await tsImport('../app/services/portfolio.ts', import.meta.url)
const mod = { url_name: 'blind_rage', item_name: 'Blind Rage' }
const set = { url_name: 'ash_prime_set', item_name: 'Ash Prime Set' }
const relic = { url_name: 'lith_a1_relic', item_name: 'Lith A1 Relic' }
const component = async path => {
  const { descriptor, errors } = parse(await readFile(new URL('../app/' + path, import.meta.url), 'utf8'))
  assert.deepEqual(errors, [])
  return descriptor
}
function useStorage() {
  const data = new Map()
  globalThis.window = { localStorage: {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, value),
  } }
  return data
}
afterEach(() => { delete globalThis.window })

test('saving twice preserves thresholds, quantities, timestamps and delivery flags', () => {
  const data = useStorage()
  assert.equal(store.addToWatchlist(mod), 'added')
  assert.equal(store.updateEntry(mod.url_name, { ownedQty: 3, alertBelow: 10, alertAbove: 40, alertAtl: true }), true)
  for (const key of ['notifiedBelow', 'notifiedAbove', 'notifiedAtl']) store.markNotified(mod.url_name, key)
  const saved = data.get('warframe_portfolio_v1')
  assert.equal(store.addToWatchlist(mod), 'existing')
  assert.equal(data.get('warframe_portfolio_v1'), saved)
  store.updateEntry(mod.url_name, { ownedQty: 4, alertBelow: 10, alertAbove: 42, alertAtl: true })
  const [row] = store.getWatchlist()
  assert.equal(row.notifiedBelow, true)
  assert.equal(row.notifiedAbove, false)
  assert.equal(row.notifiedAtl, true)
  assert.equal(store.removeFromWatchlist(mod.url_name), true)
  assert.equal(store.getWatchlist().length, 0)
})

test('blocked or full storage cannot produce a successful add', () => {
  assert.equal(store.addToWatchlist(mod), 'failed')
  globalThis.window = { get localStorage() { throw new Error('denied') } }
  assert.equal(store.addToWatchlist(mod), 'failed')
  useStorage()
  window.localStorage.setItem = () => { throw new Error('full') }
  assert.equal(store.addToWatchlist(mod), 'failed')
})

test('storage listeners distinguish local writes, cross-tab edits and clears, and unsubscribe', () => {
  useStorage()
  const events = []
  const target = new EventTarget()
  window.addEventListener = target.addEventListener.bind(target)
  window.removeEventListener = target.removeEventListener.bind(target)
  const stop = onSectionWrite((section, external = false) => events.push([section, external]))
  const fire = (key, storageArea = window.localStorage) =>
    target.dispatchEvent(Object.assign(new Event('storage'), { key, storageArea }))
  writeSection('watchlist', {})
  fire(STORAGE_KEYS.watchlist)
  fire(STORAGE_KEYS.vault)
  fire(STORAGE_KEYS.watchlist, {})
  fire(null)
  stop()
  fire(STORAGE_KEYS.watchlist)
  assert.deepEqual(events, [['watchlist', false], ['watchlist', true], ['watchlist', true]])
})

test('saves, edits and removals during sign-in survive without overwriting untouched cloud rows', () => {
  const before = { removed: mod, edited: set, unchanged: relic }
  const current = { added: mod, edited: { ...set, alertAbove: 90 }, unchanged: { ...relic } }
  const merged = { ...before, unchanged: { ...relic, ownedQty: 3 }, remote: set }
  assert.deepEqual(replayWatchlistEdits(before, current, merged), {
    added: mod, edited: current.edited, unchanged: merged.unchanged, remote: set,
  })
  assert.equal(merged.removed, mod)
})

test('only actual threshold transitions count as alert conversions', () => {
  const initial = { ownedQty: 0, alertBelow: null, alertAbove: null }
  const active = { ...initial, alertBelow: 10 }
  assert.equal(alertChange(initial, { ...initial, ownedQty: 2 }), null)
  assert.equal(alertChange(initial, active), 'create')
  assert.equal(alertChange(active, { ...active, ownedQty: 3 }), null)
  assert.equal(alertChange(active, { alertAbove: 45 }), 'update')
  assert.equal(alertChange(active, { ...active, alertAtl: true }), 'update')
  assert.equal(alertChange({ alertAtl: true }, initial), 'delete')
  assert.equal(alertChange(initial, { alertBelow: 0 }), 'create')
})

test('a second click edits the saved item in the current language without another add', async () => {
  const button = await component('components/MarketWatchButton.vue')
  const script = compile(compileScript(button, { id: 'market-watch' }).content)
  for (const code of locales) {
    useStorage()
    const { localePath, router } = await createLocalizedRouting(code, ['/', '/portfolio', '/relic/:relic', '/set/:set'])
    const events = []
    const watchlist = vue.ref({})
    const context = {
      exports: {}, require: name => {
        if (name === 'vue') return vue
        assert.equal(name, '~/utils/marketWatch')
        return { hasAlert }
      },
      ref: vue.ref, computed: vue.computed, useLocalePath: () => localePath,
      useI18n: () => ({ t: key => key }), useLocalizedName: () => ({ localName: () => 'localized' }),
      useUserData: () => ({ watchlist, watchItem(item) {
        const result = store.addToWatchlist(item)
        watchlist.value = Object.fromEntries(store.getWatchlist().map(row => [row.url_name, row]))
        return result
      } }),
      useAnalytics: () => ({
        trackAction: (...params) => events.push(params),
        trackWatchlist: (...params) => events.push(params),
      }),
      navigateTo: path => router.push(path),
    }
    runInNewContext(script, context)
    const setup = context.exports.default.setup({ urlName: mod.url_name, itemName: mod.item_name, source: 'home' }, { expose() {} })
    assert.equal(setup.label.value, 'account.stats.watchlist')
    setup.select()
    assert.equal(setup.label.value, 'portfolio.card.setUp')
    watchlist.value[mod.url_name].alertBelow = 30
    assert.equal(setup.label.value, 'portfolio.card.edit')
    await setup.select()
    assert.deepEqual(events.map(e => e[0]), ['add', 'watchlist_alert_open'])
    assert.equal(events[0][2].source, 'home')
    const prefix = code === 'en' ? '' : '/' + code
    assert.equal(router.currentRoute.value.fullPath, prefix + '/portfolio?alert=blind_rage')
    assert.equal(localePath(marketDestination(set)), prefix + '/set/ash_prime_set')
    assert.equal(localePath(marketDestination(relic)), prefix + '/relic/lith_a1_relic')
    await router.push(localePath(marketDestination({ ...mod, item_name: 'Blind Rage & #1' })))
    assert.equal(router.currentRoute.value.query.q, 'Blind Rage & #1')
    assert.equal(router.currentRoute.value.path.replace(/\/$/, ''), prefix)
  }
})

test('watchlist filter composes with English and translated search, tags and refreshed prices', async () => {
  const home = await component('pages/index.vue')
  const context = {
    exports: {}, allItems: vue.ref([mod, set, relic].map(item => ({ ...item, market: { volume: 10 }, tags: ['prime'] }))),
    all_items: vue.ref([]), watchlist: vue.ref({ [mod.url_name]: mod }), watchedOnly: vue.ref(true),
    suggestions: vue.ref(['Ira ciega', 'Ash Prime', 'Reliquia Lith A1']), search: vue.ref(' ira '),
    selection: vue.ref('All'), min_volume: vue.ref(1), includedTags: vue.ref([]), excludedTags: vue.ref([]),
    tagLogic: vue.ref('AND'),
  }
  runInNewContext(compile(declarations(home.scriptSetup.content, ['filterSelect', 'filter']) + '\nexports.filter = filter'), context)
  const visible = () => {
    context.exports.filter()
    return context.all_items.value.map(row => row.url_name)
  }
  assert.deepEqual(visible(), ['blind_rage'])
  context.search.value = 'Blind'
  assert.deepEqual(visible(), ['blind_rage'])
  context.search.value = null
  context.excludedTags.value = ['prime']
  assert.deepEqual(visible(), [])
  context.excludedTags.value = []
  context.allItems.value[0].market.volume = 0
  assert.deepEqual(visible(), [])
  context.watchedOnly.value = false
  assert.deepEqual(visible(), ['ash_prime_set', 'lith_a1_relic'])
})

test('a delayed price chart cannot erase edits or arm a hidden target', async () => {
  const sheet = await component('components/AlertEditSheet.vue')
  const ctx = {
    exports: {}, require: name => name === 'vue' ? vue : name === 'vuetify' ? { useDisplay: () => ({}) } : {},
    rowIsValid: () => true, useI18n: () => ({ t: key => key }), useItemThumb: () => ({}), useAnalytics: () => ({}),
  }
  runInNewContext(compile(compileScript(sheet, { id: 'watch-alert' }).content), ctx)
  const props = vue.reactive({ modelValue: true, entry: { ...mod, currentSell: 40 } })
  const events = []
  const form = ctx.exports.default.setup(props, { expose() {}, emit: (name, value) => events.push([name, value]) })
  assert.equal(form.target.value, null)
  assert.equal(form.suggestedTarget.value, '36')
  form.qty.value = 4
  form.direction.value = 'above'
  form.target.value = 50
  props.entry = { ...props.entry, spark: [35, 40], currentSell: 42 }
  await vue.nextTick()
  form.onSave()
  const [event, payload] = events[0]
  assert.equal(event, 'save')
  assert.equal(payload.ownedQty, 4)
  assert.equal(payload.alertAbove, 50)
  assert.equal(payload.alertBelow, null)
  assert.equal(payload.alertAtl, false)
})

test('portfolio price history waits for a saved item and is shared across subsequent writes', async () => {
  const portfolio = await component('pages/portfolio.vue')
  const source = portfolio.scriptSetup.content
  assert.match(source, /'portfolio-market-analytics'[\s\S]*?server: false, immediate: false/)
  const state = vue.ref('idle')
  const requests = []
  let stored = []
  const context = {
    exports: {}, watchlist: vue.ref([]), historyState: state, activeEntry: vue.ref(null), sheetOpen: vue.ref(false),
    getWatchlist: () => stored, subscribeWatchlistLive() {},
    loadHistory() { requests.push('history'); state.value = 'pending' },
  }
  runInNewContext(compile(declarations(source, ['refresh']) + '\nexports.refresh = refresh'), context)
  context.exports.refresh()
  assert.equal(requests.length, 0)
  stored = [mod]
  context.exports.refresh()
  context.exports.refresh()
  state.value = 'success'
  stored = [mod, set]
  context.exports.refresh()
  assert.equal(requests.length, 1)
})

test('Foundry reuses live catalogue asks, ignores invalid prices and links ordinary gear to search', async () => {
  const page = await component('pages/foundry/[[tab]].vue')
  const source = page.scriptSetup.content
  assert.doesNotMatch(source, /market_analytics/)
  const marketStore = vue.reactive({ allItems: [] })
  const context = { exports: {}, computed: vue.computed, marketStore, marketDestination, localePath: path => '/es' + path }
  runInNewContext(compile(declarations(source, ['marketByUrl', 'priceOf', 'priceLink']) +
    '\nexports.price = priceOf; exports.link = priceLink'), context)
  const { price, link } = context.exports
  assert.equal(price(mod.url_name), null)
  marketStore.allItems = [{ ...mod, market: { sell: 42 } }, { ...set, market: { sell: 97 } }]
  assert.equal(price(mod.url_name), 42)
  assert.equal(link(mod.url_name, 'Otro'), '/es/?q=Blind%20Rage')
  assert.equal(link(set.url_name, 'Otro'), '/es/set/ash_prime_set')
  for (const sell of [0, -5, NaN, Infinity, undefined]) {
    marketStore.allItems = [{ ...mod, market: { sell } }]
    assert.equal(price(mod.url_name), null)
  }
  marketStore.allItems = [{ ...mod, market: { sell: 39 } }]
  assert.equal(price(mod.url_name), 39)
})

test('an empty vault loads no history and the first holding starts a single request', async () => {
  const page = await component('pages/vault.vue')
  const source = page.scriptSetup.content
  assert.match(source, /'vault-market-analytics'[\s\S]*?server: false, immediate: false/)
  assert.doesNotMatch(page.template.content, /localePath\('\/set\//)
  assert.equal(page.template.content.match(/localePath\(marketDestination/g).length, 3)
  const vault = vue.ref({})
  const historyState = vue.ref('idle')
  let requests = 0
  const context = {
    exports: {}, computed: vue.computed, watch: vue.watch, ud: { vault }, historyState,
    loadHistory() { requests++; historyState.value = 'pending' },
  }
  const watcher = source.match(/watch\(hasHoldings, loadHoldingHistory, .*\)/)[0]
  const stop = runInNewContext(compile(declarations(source, ['hasHoldings', 'loadHoldingHistory']) +
    '\n' + watcher), context)
  assert.equal(requests, 0)
  vault.value = { blind_rage: mod }
  await vue.nextTick()
  assert.equal(requests, 1)
  historyState.value = 'success'
  vault.value = {}
  await vue.nextTick()
  vault.value = { ash_prime_set: set }
  await vue.nextTick()
  assert.equal(requests, 1)
  stop()
})

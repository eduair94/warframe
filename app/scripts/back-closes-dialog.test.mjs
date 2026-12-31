import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const source = await readFile(new URL('../app/plugins/back-closes-dialog.client.ts', import.meta.url), 'utf8')
const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText

/** The history of a tab, as a browser keeps it: `popstate` comes later, and only between pages of the site. */
function browser(entries) {
  const listeners = []
  const copy = state => structuredClone(state)
  let at = entries.length - 1
  const location = { protocol: 'https:', host: 'x', get pathname() { return entries[at].url.split('?')[0] }, get search() { return entries[at].url.match(/\?.*/)?.[0] ?? '' }, hash: '' }
  const tab = { entries, left: false, get at() { return at } }
  const write = (step) => (state, _, url) => {
    const address = url ? url.replace('https://x', '') : entries[at].url
    at += step
    entries.splice(at, step ? Infinity : 1, { url: address, state: copy(state) })
  }
  const history = {
    get state() { return entries[at].state }, get length() { return entries.length },
    pushState: write(1), replaceState: write(0),
    back: () => history.go(-1), forward: () => history.go(1),
    go(steps) {
      setTimeout(() => {
        const next = at + steps
        if (!entries[next]) return
        at = next
        if (entries[at].outside) { tab.left = true; return }
        let stopped = false
        const event = { state: entries[at].state, stopImmediatePropagation: () => { stopped = true } }
        // In the order they were added: Chrome 158 has no turn of its own for the capture phase here.
        for (const fn of listeners) if (!stopped) fn(event)
      })
    },
  }
  const window = {
    history, location, scrollX: 0, scrollY: 0, removeEventListener() {},
    addEventListener: (type, fn) => { if (type === 'popstate') listeners.push(fn) },
  }
  return { tab, window, history, location }
}

const settle = () => new Promise(resolve => setTimeout(resolve, 25))
let createWebHistory, createRouter

/** The plugin with the real router on that history: a mock of the router once hid that the plugin did nothing. */
async function visit(entries, ...paths) {
  const { tab, window, history, location } = browser(entries)
  let layers = 0
  let stays = false
  let seen
  const document = {
    querySelector: () => layers ? {} : null, querySelectorAll: () => [], createElement: () => ({}), body: {}, addEventListener() {}, removeEventListener() {},
    activeElement: { dispatchEvent: (event) => { if (event.key === 'Escape' && !stays) page.close() } },
  }
  Object.assign(globalThis, { window, document, history, location })
  let plugin, ready
  runInNewContext(code, {
    exports: {}, defineNuxtPlugin: (definition) => { plugin = definition },
    window, document, setTimeout, clearTimeout, MutationObserver: class { constructor(fn) { seen = fn } observe() {} },
    KeyboardEvent: class { constructor(type, init) { Object.assign(this, { type, ...init }) } },
  })
  const nuxtApp = { hooks: { hookOnce: (name, fn) => {
    // Only this moment: to wait for an idle browser lost the first touch on a phone.
    assert.equal(name, 'app:suspense:resolve')
    ready = fn
  } } }
  // Nuxt starts the plugins by their order, and its router has -20.
  const first = plugin.order < -20
  if (first) plugin.setup(nuxtApp)
  ;({ createWebHistory, createRouter } = await import('vue-router'))
  const router = nuxtApp.$router = createRouter({ history: createWebHistory(), routes: [{ path: '/:page*', component: {} }] })
  if (!first) plugin.setup(nuxtApp)
  const visits = []
  router.afterEach(to => { visits.push(to.fullPath) })
  router.install({ component() {}, config: { globalProperties: {} }, provide() {}, unmount() {} })
  await settle()
  ready()
  const page = {
    tab, visits, open() { layers++; seen() }, close() { layers--; seen() }, keep() { stays = true },
    get layers() { return layers }, get address() { return tab.entries[tab.at].url }, get path() { return router.currentRoute.value.fullPath },
    async back() { window.history.back(); await settle() }, async forward() { window.history.forward(); await settle() },
    async go(steps) { window.history.go(steps); await settle() },
    async push(path) { await router.push(path); await settle() }, async replace(path) { await router.replace(path); await settle() },
  }
  await settle()
  for (const path of paths) await page.push(path)
  visits.length = 0
  return page
}
const fromSearch = (url = '/live') => [{ url: 'https://search', outside: true }, { url, state: null }]

test('somebody who came straight to the page: back closes the dialog and stays, the next back leaves', async () => {
  const page = await visit(fromSearch())
  page.open()
  await settle()
  await page.back()
  assert.deepEqual([page.layers, page.path, page.tab.left], [0, '/live', false])
  assert.deepEqual(page.visits, [], 'the router and its page views never hear of it')
  await page.back()
  assert.equal(page.tab.left, true)
})

test('a dialog closed by its own button leaves nothing behind: one back is enough to leave', async () => {
  const page = await visit(fromSearch())
  for (const _ of [1, 2]) {
    page.open()
    await settle()
    page.close()
    await settle()
  }
  assert.deepEqual([page.path, page.tab.at, page.visits.length], ['/live', 1, 0])
  await page.back()
  assert.equal(page.tab.left, true)
})

test('back closes the open dialog and stays; the next back goes to the page before', async () => {
  const page = await visit(fromSearch('/faq'), '/live')
  page.open()
  await settle()
  await page.back()
  assert.deepEqual([page.layers, page.path, page.address], [0, '/live', '/live'])
  await page.back()
  assert.deepEqual([page.path, page.address], ['/faq', '/faq'])
})

test('after a back that closed the menu, its links work the first time and back closes it again', async () => {
  const page = await visit(fromSearch('/faq'), '/live')
  for (const _ of [1, 2]) {
    page.open()
    await settle()
    await page.back()
    assert.deepEqual([page.layers, page.path], [0, '/live'])
  }
  page.open()
  await settle()
  await page.push('/screener')
  page.close()
  await settle()
  assert.equal(page.path, '/screener')
  await page.back()
  assert.deepEqual([page.path, page.address], ['/live', '/live'], 'the page takes the place of the menu')
})

test('an entry of the same page is not a page to leave: the filter stays until the dialog is closed', async () => {
  const page = await visit(fromSearch(), '/live?q=rhino')
  page.open()
  await settle()
  await page.back()
  assert.deepEqual([page.layers, page.address], [0, '/live?q=rhino'])
  await page.back()
  assert.equal(page.address, '/live')
})

test('a dialog over another: one back for each', async () => {
  const page = await visit(fromSearch())
  page.open()
  page.open()
  await settle()
  await page.back()
  assert.deepEqual([page.layers, page.tab.left], [1, false])
  await page.back()
  assert.deepEqual([page.layers, page.tab.left], [0, false])
})

test('a dialog that does not let itself be closed keeps the page too', async () => {
  const page = await visit(fromSearch())
  page.keep()
  page.open()
  await settle()
  await page.back()
  await page.back()
  assert.deepEqual([page.layers, page.path, page.tab.left], [1, '/live', false])
})

test('a filter written in the address with the dialog open is written on the page, under the dialog', async () => {
  const page = await visit(fromSearch())
  page.open()
  await settle()
  await page.replace('/live?q=ash')
  await page.back()
  assert.deepEqual([page.layers, page.address], [0, '/live?q=ash'])
  assert.deepEqual(page.tab.entries.slice(0, 2).map(entry => entry.url), ['https://search', '/live?q=ash'])
})

test('forward to a closed dialog, and a page loaded again with one open, come back to the page', async () => {
  const page = await visit(fromSearch())
  page.open()
  await settle()
  await page.back()
  await page.forward()
  assert.deepEqual([page.tab.at, page.layers, page.path], [1, 0, '/live'])
  const again = await visit(page.tab.entries.map((entry, i) => i === 1 ? { ...entry } : entry))
  assert.deepEqual([again.tab.at, again.path], [1, '/live'])
  await again.push('/faq')
  await again.back()
  assert.deepEqual([again.tab.at, again.address, again.tab.left], [1, '/live', false], 'the page does not take itself for a dialog')
})

test('several pages back from a dialog is a move of the router', async () => {
  const page = await visit(fromSearch('/faq'), '/live')
  page.open()
  await settle()
  await page.go(-2)
  assert.deepEqual([page.path, page.address], ['/faq', '/faq'])
})

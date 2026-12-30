import assert from 'node:assert/strict'
import test from 'node:test'
import { tsImport } from 'tsx/esm/api'

const hooks = {}, routerHooks = {}, state = { value: '' }, loaded = []
let listeners = []
// `online` is what the browser says; `answers`, whether the site can be reached.
const net = { online: true, answers: true }
Object.defineProperty(globalThis, 'navigator', { value: { get onLine() { return net.online } }, configurable: true })
Object.assign(globalThis, {
  window: { addEventListener: (_, run) => listeners.push(run) },
  setTimeout: () => 0, // only the `online` event wakes the wait in these tests
  fetch: async (_, { signal }) => { assert.ok(signal, 'a site that never answers must not hold the reader'); if (!net.answers) throw new TypeError('Failed to fetch') },
  defineNuxtPlugin: setup => setup,
  useRouter: () => ({
    beforeEach: run => { routerHooks.beforeEach = run },
    beforeResolve: run => { routerHooks.beforeResolve = run },
    onError: run => { routerHooks.onError = run },
  }),
  useState: () => state,
  reloadNuxtApp: ({ path }) => loaded.push(path),
})
const { default: plugin } = await tsImport('../app/plugins/chunk-reload.client.ts', import.meta.url)
plugin({ hook: (name, run) => { hooks[name] = run } })

const settle = () => new Promise(resolve => setImmediate(resolve))
const go = (path, from = '/') => routerHooks.beforeEach({ path }, { path: from })
async function fail(path) {
  const error = new Error('Failed to fetch dynamically imported module')
  go(path)
  hooks['app:chunkError']({ error })
  routerHooks.onError(error, { fullPath: path })
  await settle()
}
async function reconnect() {
  net.online = net.answers = true
  listeners.splice(0).forEach(run => run())
  await settle()
}
const disconnect = (saysOnline = false) => { net.online = saysOnline; net.answers = false }

test('with a connection, a page whose script is gone is loaded from the server', async () => {
  await fail('/endo')
  assert.deepEqual(loaded.splice(0), ['/endo'])
  assert.equal(state.value, '')
})

for (const saysOnline of [false, true]) {
  test(`without internet (browser says online: ${saysOnline}) the page stays and the chosen one opens later, once`, async () => {
    disconnect(saysOnline)
    await fail('/live')
    assert.deepEqual(loaded, [])
    assert.equal(state.value, '/live')
    await reconnect()
    assert.deepEqual(loaded.splice(0), ['/live'])
    assert.equal(state.value, '')
    await reconnect()
    assert.deepEqual(loaded, [])
  })
}

test('a filter of the page being read keeps the wait; another page ends it', async () => {
  disconnect()
  await fail('/live')
  go('/endo', '/endo')
  assert.equal(state.value, '/live')
  go('/flip', '/endo')
  assert.equal(state.value, '')
  await reconnect()
  assert.deepEqual(loaded, [])
})

test('after a new version, a page is asked to the server only when it can answer', async () => {
  hooks['app:manifest:update']()
  const flip = [{ path: '/flip', fullPath: '/flip' }, { path: '/endo' }]
  assert.equal(await routerHooks.beforeResolve(...flip), undefined)
  assert.deepEqual(loaded.splice(0), ['/flip'])
  disconnect()
  assert.equal(await routerHooks.beforeResolve({ path: '/endo', fullPath: '/endo?sort=ask' }, { path: '/endo' }), undefined)
  assert.equal(await routerHooks.beforeResolve(...flip), false)
  await settle()
  assert.deepEqual(loaded, [])
  assert.equal(state.value, '/flip')
  await reconnect()
  assert.deepEqual(loaded.splice(0), ['/flip'])
})

test('other errors do not reload', async () => {
  routerHooks.onError(new Error('another'), { fullPath: '/flip' })
  await settle()
  assert.deepEqual(loaded, [])
})

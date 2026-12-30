import assert from 'node:assert/strict'
import test from 'node:test'
import { tsImport } from 'tsx/esm/api'

const hooks = {}, routerHooks = {}, state = { value: '' }, loaded = [], listeners = {}
const page = { onLine: true }
Object.defineProperty(globalThis, 'navigator', { value: page, configurable: true })
Object.assign(globalThis, {
  window: { addEventListener: (name, run) => { listeners[name] = run } },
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
const fail = (path) => {
  const error = new Error('Failed to fetch dynamically imported module')
  routerHooks.beforeEach()
  hooks['app:chunkError']({ error })
  routerHooks.onError(error, { fullPath: path })
}

test('with a connection, a page whose script is gone is loaded from the server', () => {
  fail('/endo')
  assert.deepEqual(loaded.splice(0), ['/endo'])
})

test('without one, the page being read stays and the chosen one opens when the connection is back', () => {
  page.onLine = false
  fail('/live')
  assert.deepEqual(loaded, [])
  assert.equal(state.value, '/live')
  listeners.online()
  assert.deepEqual(loaded.splice(0), ['/live'])
  assert.equal(state.value, '')
  listeners.online()
  assert.deepEqual(loaded, [], 'only once')
})

test('going somewhere else forgets the page that was waiting, and other errors do not reload', () => {
  fail('/live')
  routerHooks.beforeEach()
  listeners.online()
  routerHooks.onError(new Error('another'), { fullPath: '/flip' })
  assert.deepEqual(loaded, [])
})

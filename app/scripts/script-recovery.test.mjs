import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import * as recovery from '../app/utils/script-recovery.ts'
import { compile } from './helpers/locale-routing.mjs'

const { checkScripts, claimReload, isScriptLoadError, retryDelay } = recovery
const lost = new TypeError('Failed to fetch dynamically imported module: https://site.test/_nuxt/page.js')
const ok = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) })
const memory = () => {
  const data = new Map()
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) }
}

test('every browser wording of a lost script is recognised, other failures are not', () => {
  assert.equal(isScriptLoadError(lost), true)
  assert.equal(isScriptLoadError(new TypeError('error loading dynamically imported module: https://a/b.js')), true)
  assert.equal(isScriptLoadError(new TypeError('Importing a module script failed.')), true)
  assert.equal(isScriptLoadError(new Error('Unable to preload CSS for /_nuxt/a.css')), true)
  assert.equal(isScriptLoadError(new TypeError("Cannot read properties of undefined (reading 'x')")), false)
  assert.equal(isScriptLoadError(undefined), false)
})

test('scripts are ready only when all of them arrive', async () => {
  assert.equal(await checkScripts(['a', 'b'], ok), 'ready')
  assert.equal(await checkScripts(['a', 'b'], async (url) => url === 'a' ? ok() : Promise.reject(new TypeError('Failed to fetch'))), 'unreachable')
  assert.equal(await checkScripts(['a', 'b'], async (url) => url === 'a' ? { ok: false } : Promise.reject(new TypeError('Failed to fetch'))), 'missing')
  assert.equal(await checkScripts(['a'], async () => ({ ok: true, arrayBuffer: () => Promise.reject(new TypeError('network error')) })), 'unreachable')
})

test('a page reloads twice at most in ten minutes, and never without storage', () => {
  const storage = memory()
  assert.equal(claimReload(storage, '/a', 0), true)
  assert.equal(claimReload(storage, '/a', 1000), true)
  assert.equal(claimReload(storage, '/a', 2000), false)
  assert.equal(claimReload(storage, '/b', 3000), true)
  assert.equal(claimReload(storage, '/b', 11 * 60_000), true)
  assert.equal(claimReload({ getItem: () => { throw new Error('denied') }, setItem: () => {} }, '/a'), false)
})

/** Runs the plugin up to the moment of mounting. `error` = what Nuxt's router left in the payload. */
async function start({ error, layoutError, responses = [], serverRendered = true }) {
  const waits = []
  const tries = responses.length + 1
  const hooks = {}
  const listeners = {}
  const calls = { reloads: 0, unrecoverable: 0, requested: new Set() }
  const source = await readFile(new URL('../app/plugins/script-recovery.client.ts', import.meta.url), 'utf8')
  const load = (id) => {
    if (id === '~/utils/script-recovery') return recovery
    assert.equal(id, '~/layouts/default.vue')
    if (layoutError) throw layoutError
    return {}
  }
  const context = {
    exports: {}, require: load, defineNuxtPlugin: (plugin) => plugin,
    setTimeout: (done, ms) => { waits.push(ms); if (waits.length <= tries) setImmediate(done) },
    window: { addEventListener: (name, run) => { listeners[name] = run } }, sessionStorage: memory(),
    location: { pathname: '/relic/x', reload: () => { calls.reloads++ } },
    document: { querySelectorAll: () => [{ href: 'https://site.test/_nuxt/part.js' }] },
    fetch: (url) => { calls.requested.add(url); return (responses.shift() ?? ok)() },
  }
  runInNewContext(compile(source), context)
  context.exports.default.setup({
    payload: { serverRendered, error },
    hook: (name, run) => { hooks[name] = run },
    callHook: (name) => { if (name === 'app:script-unrecoverable') calls.unrecoverable++ },
  })
  const mount = hooks['app:beforeMount']?.()
  const mounts = await Promise.race([Promise.resolve(mount).then(() => true), new Promise((r) => setTimeout(r, 100, false))])
  return { ...calls, mounts, listeners }
}

const offline = () => Promise.reject(new TypeError('Failed to fetch'))

test('a page that lost a script keeps the server HTML and starts again when the network is back', async () => {
  const result = await start({ error: lost, responses: [offline, offline] })
  assert.equal(result.mounts, false, 'the error page is not mounted over the content')
  assert.deepEqual([...result.requested], ['https://site.test/_nuxt/part.js', 'https://site.test/_nuxt/page.js'])
  assert.equal(result.reloads, 1)
  assert.equal(result.unrecoverable, 0)
})

test('a lost layout script keeps the page too', async () => {
  const result = await start({ layoutError: lost })
  assert.equal(result.mounts, false)
  assert.equal(result.reloads, 1)
})

test('it keeps trying at a steady pace, and at once when the browser is online again', async () => {
  assert.deepEqual([0, 1, 2, 3, 4, 50].map(retryDelay), [1000, 5000, 15000, 45000, 45000, 45000])
  assert.equal(typeof (await start({ error: lost })).listeners.online, 'function')
})

test('a healthy page and any other error start as before', async () => {
  assert.equal((await start({})).mounts, true)
  assert.equal((await start({ error: new Error('boom') })).mounts, true)
  assert.equal((await start({ error: { statusCode: 404, message: 'Page not found' } })).mounts, true)
  assert.equal((await start({ error: lost, serverRendered: false })).mounts, true)
})

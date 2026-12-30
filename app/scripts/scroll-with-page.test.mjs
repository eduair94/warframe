import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { createHooks } from 'hookable'
import { compile } from './helpers/locale-routing.mjs'

const code = compile(await readFile(new URL('../app/plugins/scroll-with-page.client.ts', import.meta.url), 'utf8'))
const at = (address) => {
  const [path, hash = ''] = address.split('#')
  return { path: path.split('?')[0], hash: hash && '#' + hash, matched: [{}] }
}

test('Nuxt still installs its scroll function in "app:created", from a plugin that goes first', async () => {
  const nuxt = await readFile(new URL('../node_modules/nuxt/dist/pages/runtime/plugins/router.js', import.meta.url), 'utf8')
  assert.match(nuxt, /enforce: "pre"/)
  assert.match(nuxt, /hookOnce\("app:created"[\s\S]*router\.options\.scrollBehavior = routerOptions\.scrollBehavior/)
})

test('a new page is shown at its top, "Back" and "Forward" where it was left, and the rest is left to Nuxt', async () => {
  const hooks = createHooks()
  const options = {}
  // As nuxt/dist/pages/runtime/plugins/router.js does, which runs before every other plugin.
  hooks.hookOnce('app:created', async () => { await null; options.scrollBehavior = () => 'nuxt' })
  runInNewContext(code, { exports: {}, Promise, defineNuxtPlugin: run => run({ hooks, hook: hooks.hook }), useRouter: () => ({ options }) })
  await hooks.callHook('app:created')
  const move = async (from, to, saved = null, shown = 'page:finish') => {
    let place = 'waiting'
    const asked = Promise.resolve(options.scrollBehavior(at(to), from ? at(from) : { matched: [] }, saved)).then((value) => { place = value })
    await new Promise(setImmediate)
    const before = place
    await hooks.callHook(shown)
    await asked
    return [before, typeof place === 'object' ? { ...place } : place]
  }
  const top = { left: 0, top: 0, behavior: 'instant' }
  assert.deepEqual(await move('', '/faq'), ['nuxt', 'nuxt'], 'the first page')
  assert.deepEqual(await move('/faq', '/live'), ['waiting', top], 'not before the page is there')
  assert.deepEqual(await move('/live', '/live?q=rhino'), ['nuxt', 'nuxt'], 'a filter')
  assert.deepEqual(await move('/live', '/guides#top'), ['nuxt', 'nuxt'], 'an address with #')
  assert.deepEqual(await move('/live', '/faq', { left: 0, top: 700 }), ['waiting', { left: 0, top: 700, behavior: 'instant' }])
  assert.deepEqual(await move('/live', '/faq#a', { left: 0, top: 9 }), ['waiting', { left: 0, top: 9, behavior: 'instant' }])
  assert.deepEqual(await move('/live', '/faq', null, 'page:loading:end'), ['waiting', top], 'a page that was not drawn again')
})

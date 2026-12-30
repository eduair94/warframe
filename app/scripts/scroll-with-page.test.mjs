import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { createMemoryHistory, createRouter } from 'vue-router'

const source = await readFile(new URL('../app/plugins/scroll-with-page.client.ts', import.meta.url), 'utf8')
const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText

test('a new page is shown at its top, "Back" where it was left, and the rest is left to the router', async () => {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:page*', component: {} }] })
  router.listening = true // what installing it in the app does
  const window = { history: { state: { scroll: { left: 0, top: 700 } } }, scrollTo: ({ top, behavior }) => scrolled.push([top, behavior]) }
  let scrolled = [], finish
  runInNewContext(code, {
    exports: {}, window, useRouter: () => router,
    defineNuxtPlugin: run => run({ hook: (name, fn) => { assert.equal(name, 'page:finish'); finish = fn } }),
  })
  const shown = async (move) => {
    scrolled = []
    await move()
    finish()
    finish() // a second page event does not move the reader again
    return scrolled
  }
  const back = async () => { router.back(); await new Promise(resolve => setTimeout(resolve, 5)) }
  assert.deepEqual(await shown(() => router.push('/faq')), [], 'the first page')
  assert.deepEqual(await shown(() => router.push('/live')), [[0, 'instant']])
  assert.deepEqual(await shown(() => router.push('/live?q=rhino')), [], 'a filter')
  assert.deepEqual(await shown(() => router.push('/guides#top')), [], 'an address with #')
  assert.deepEqual(await shown(back), [[700, 'instant']])
  window.history.state = null
  assert.deepEqual(await shown(back), [], 'the same page')
  assert.deepEqual(await shown(back), [], 'nothing was saved')
  assert.deepEqual(await shown(() => router.push('/set')), [[0, 'instant']])
})

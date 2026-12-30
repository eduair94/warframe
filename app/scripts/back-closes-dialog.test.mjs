import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { createMemoryHistory, createRouter } from 'vue-router'

const source = await readFile(new URL('../app/plugins/back-closes-dialog.client.ts', import.meta.url), 'utf8')
const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText

/** The plugin with the real router: a mock of it once hid that the plugin did nothing. */
async function visit(...paths) {
  const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/:page*', component: {} }] })
  router.listening = true // what installing it in the app does
  const page = { open: false }
  runInNewContext(code, {
    exports: {}, defineNuxtPlugin: run => run(), useRouter: () => router,
    document: {
      querySelector: () => page.open ? {} : null,
      activeElement: { dispatchEvent: event => { if (event.key === 'Escape') page.open = false } },
    },
    KeyboardEvent: class { constructor(type, init) { Object.assign(this, { type, ...init }) } },
  })
  for (const path of paths) await router.push(path)
  page.path = () => router.currentRoute.value.path
  page.address = () => router.options.history.location
  page.push = path => router.push(path)
  page.back = async () => { router.back(); await new Promise(resolve => setTimeout(resolve, 5)) }
  return page
}

test('back closes the open dialog and stays; the next back leaves', async () => {
  const page = await visit('/faq', '/live')
  page.open = true
  await page.back()
  assert.deepEqual([page.open, page.path(), page.address()], [false, '/live', '/live'])
  await page.back()
  assert.deepEqual([page.path(), page.address()], ['/faq', '/faq'])
})

test('after a back that closed the menu, its links work the first time and back closes it again', async () => {
  const page = await visit('/faq', '/live')
  page.open = true
  await page.back()
  page.open = true
  await page.back()
  assert.deepEqual([page.open, page.path()], [false, '/live'])
  page.open = true
  await page.push('/screener')
  assert.equal(page.path(), '/screener')
})

test('an entry of the same page is not a page to leave', async () => {
  const page = await visit('/live', '/live?q=rhino')
  page.open = true
  await page.back()
  assert.deepEqual([page.open, page.address()], [true, '/live'])
})

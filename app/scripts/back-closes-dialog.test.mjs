import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const source = await readFile(new URL('../app/plugins/back-closes-dialog.client.ts', import.meta.url), 'utf8')
const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText

function setup(layerOpen) {
  let guard, after, pop
  const keys = []
  runInNewContext(code, {
    exports: {}, setTimeout: () => 0, defineNuxtPlugin: run => run(),
    useRouter: () => ({ beforeEach: fn => { guard = fn }, afterEach: fn => { after = fn } }),
    window: { addEventListener: (name, fn, options) => { assert.equal(name, 'popstate'); assert.equal(options.capture, true); pop = fn } },
    document: { querySelector: () => layerOpen ? {} : null, activeElement: { dispatchEvent: event => keys.push(event.key) } },
    KeyboardEvent: class { constructor(type, init) { Object.assign(this, { type, ...init }) } },
  })
  // As vue-router does: a refused "Back" is undone with another move of the history, once the navigation is over.
  const go = (to, from, byBack) => {
    if (byBack) pop()
    const answer = guard({ path: to }, { path: from })
    after()
    if (byBack && answer === false) pop()
    return answer
  }
  return { go, keys }
}

test('back closes the open dialog and stays; the next back leaves', () => {
  const page = setup(true)
  assert.equal(page.go('/faq', '/live', true), false)
  assert.deepEqual(page.keys, ['Escape'])
  // Opened again: its links work, and so does another "Back".
  assert.equal(page.go('/set/ash_prime_set', '/live', false), undefined)
  assert.equal(page.go('/faq', '/live', true), false)
  assert.equal(setup(false).go('/faq', '/live', true), undefined)
})

test('a link inside a dialog still works, and so does an entry of the same page', () => {
  const page = setup(true)
  assert.equal(page.go('/set/ash_prime_set', '/live', false), undefined)
  assert.equal(page.go('/live', '/live', true), undefined)
  assert.equal(page.go('/set/ash_prime_set', '/live', false), undefined)
  assert.deepEqual(page.keys, [])
})

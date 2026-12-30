import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { compileTemplate, parse } from '@vue/compiler-sfc'
import { createSSRApp } from 'vue'
import { renderToString } from '@vue/server-renderer'

const { descriptor } = parse(await readFile(new URL('../app/components/GuideArticle.vue', import.meta.url), 'utf8'))
const find = (node, wanted) => wanted(node) ? node : (node.children || []).map(child => find(child, wanted)).find(Boolean)
const nav = find(descriptor.template.ast, node => node.tag === 'nav')

async function render(tocOpen) {
  // The v-if needs its siblings to compile alone, so the element is rendered inside a parent.
  const { code, errors } = compileTemplate({ source: `<div>${nav.loc.source}</div>`, filename: 'GuideArticle.vue', id: 'guide-toc', ssr: true, ssrCssVars: [] })
  assert.deepEqual(errors, [])
  const require = createRequire(import.meta.url)
  const module = { exports: {} }
  const cjs = (await (await import('esbuild')).transform(code, { format: 'cjs' })).code
  new Function('module', 'exports', 'require', cjs)(module, module.exports, require)
  const toc = [{ id: 'farm', title: 'Farm' }, { id: 'spend', title: 'Spend' }, { id: 'sell', title: 'Sell' }]
  return renderToString(createSSRApp({ ssrRender: module.exports.ssrRender, setup: () => ({ toc, tocOpen, onThisPage: 'On this page', onTocClick() {} }) }))
}

test('the index of a guide starts closed, says so, and keeps its links in the page', async () => {
  const closed = await render(false)
  const button = closed.match(/<button[^>]*>/)[0]
  assert.match(button, /type="button"/)
  assert.match(button, /aria-expanded="false"/)
  const list = button.match(/aria-controls="([^"]+)"/)[1]
  assert.match(closed, new RegExp(`<ol id="${list}"`))
  assert.deepEqual([...closed.matchAll(/href="#(\w+)"/g)].map(m => m[1]), ['farm', 'spend', 'sell'])
  assert.doesNotMatch(closed.match(/<nav[^>]*>/)[0], /is-open/)
  const open = await render(true)
  assert.match(open, /aria-expanded="true"/)
  assert.match(open.match(/<nav[^>]*>/)[0], /is-open/)
})

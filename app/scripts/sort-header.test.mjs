import assert from 'node:assert/strict'
import test from 'node:test'
import * as renderer from 'vue/server-renderer'
import * as vue from 'vue'
import { readdir, readFile } from 'node:fs/promises'
import { loadSsrComponent } from './helpers/ssr-component.mjs'

const SortTh = await loadSsrComponent(new URL('../app/components/SortTh.vue', import.meta.url))
const render = dir => renderer.renderToString(vue.createSSRApp({ render: () => vue.h(SortTh, { dir, class: 'col-name' }, () => 'Price') }))

test('a sortable header is a button that tells its direction', async () => {
  for (const [dir, aria] of [['asc', 'ascending'], ['desc', 'descending'], [null, 'none']]) {
    const html = await render(dir)
    assert.match(html, new RegExp(`<th[^>]*aria-sort="${aria}"`))
    assert.match(html, /<th[^>]*class="[^"]*col-name/)
    assert.match(html, /<button type="button"[^>]*>.*Price/s)
  }
})

test('no page sorts from a bare header, which the keyboard cannot reach', async () => {
  const dir = new URL('../app/pages/', import.meta.url)
  for (const file of (await readdir(dir, { recursive: true })).filter(name => name.endsWith('.vue'))) {
    assert.doesNotMatch(await readFile(new URL(file.replaceAll('\\', '/').replaceAll('[', '%5B').replaceAll(']', '%5D'), dir), 'utf8'), /<th\b[^>]*@click/, file)
  }
})

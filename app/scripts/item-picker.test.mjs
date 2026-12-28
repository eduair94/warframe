import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { compileTemplate, parse } from '@vue/compiler-sfc'
import { parse as parseHtml } from '@vue/compiler-dom'
import * as vue from 'vue'
import * as renderer from 'vue/server-renderer'
import { compile } from './helpers/locale-routing.mjs'
import { loadSsrComponent } from './helpers/ssr-component.mjs'

// What the installed VAutocomplete hands to `#item`, read from its own source:
// a major upgrade already changed this shape once and emptied four pickers.
const vuetify = await readFile(new URL('../node_modules/vuetify/lib/components/VAutocomplete/VAutocomplete.js', import.meta.url), 'utf8')
const call = vuetify.match(/slots\.item\?\.\(\{([^}]*)\}\)/)?.[1]
assert.ok(call, 'VAutocomplete still renders its options through the item slot')
const slotScope = (item, itemProps) => runInNewContext(`({${call}})`, { item, index: 0, itemProps })

const row = { url_name: 'ash_prime_set', item_name: 'Ash Prime Set', name: 'Conjunto Ash Prime', thumb: 'ash.png' }
const elements = node => [node, ...(node.children ?? []).flatMap(elements)]
const passthrough = tag => ({ inheritAttrs: false, setup: (_, { attrs, slots }) => () => vue.h(tag, attrs, [slots.prepend?.(), slots.default?.()]) })

for (const page of ['portfolio', 'vault', 'goals', 'ledger']) {
  test(`${page}: every option of the item picker shows its name and image`, async () => {
    const { template } = parse(await readFile(new URL(`../app/pages/${page}.vue`, import.meta.url), 'utf8')).descriptor
    const picker = elements(parseHtml(template.content)).find(node => node.tag === 'v-autocomplete')
    const slot = picker.children.find(node => node.props?.some(prop => prop.name === 'slot' && prop.arg?.content === 'item'))
    const compiled = compileTemplate({ source: `<picker>${slot.loc.source}</picker>`, filename: `${page}.vue`, id: page, ssr: true, ssrCssVars: [] })
    assert.deepEqual(compiled.errors, [])
    const context = { exports: {}, require: name => name === 'vue' ? vue : renderer }
    runInNewContext(compile(compiled.code), context)

    const itemThumb = ({ urlName, itemName, thumb }) => [urlName, itemName, thumb].join('|')
    const app = vue.createSSRApp({ ssrRender: context.exports.ssrRender, setup: () => ({ itemThumb }) })
    app.component('Picker', { setup: (_, { slots }) => () => slots.item(slotScope({ raw: row, title: row.name, value: row.url_name }, { 'data-value': row.url_name })) })
    app.component('ItemPickerOption', await loadSsrComponent(new URL('../app/components/ItemPickerOption.vue', import.meta.url), { useItemThumb: () => ({ itemThumb }) }))
    app.component('VListItem', passthrough('li'))
    app.component('VAvatar', passthrough('span'))
    app.component('VImg', passthrough('img'))
    const html = await renderer.renderToString(app)
    assert.match(html, /title="Conjunto Ash Prime"/)
    assert.match(html, /data-value="ash_prime_set"/, 'the option stays selectable')
    assert.match(html, /src="ash_prime_set\|Ash Prime Set\|ash\.png"/)
  })
}

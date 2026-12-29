import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { parse } from '@vue/compiler-sfc'
import { parse as parseHtml } from '@vue/compiler-dom'
import { filterItems } from '../node_modules/vuetify/lib/composables/filter.js'
import { meantSlug } from '../app/utils/entity-slug.ts'
import { ITEM_FILTER_KEYS } from '../app/utils/item-picker.ts'

const sets = [{ url_name: 'ash_prime_set' }, { url_name: 'ack_and_brunt_set' }]
const relics = [{ url_name: 'axi_a1_relic' }]

test('other ways of writing an item lead to its page', () => {
  for (const written of ['ash-prime-set', 'ASH_PRIME_SET', 'Ash Prime Set', 'ash_prime', ' ash prime ', 'https://warframe.market/items/ash_prime_set', 'https://warframe.market/ru/items/ash_prime_set?type=sell']) {
    assert.equal(meantSlug('set', written, sets), 'ash_prime_set', written)
  }
  assert.equal(meantSlug('set', 'Ack & Brunt', sets), 'ack_and_brunt_set')
  for (const written of ['Axi A1', 'axi_a1', 'axi-a1-relic']) assert.equal(meantSlug('relic', written, relics), 'axi_a1_relic', written)
})

test('a right address, an unknown item and an empty catalogue do not redirect', () => {
  assert.equal(meantSlug('set', 'ash_prime_set', sets), null)
  assert.equal(meantSlug('set', 'nothing_like_this', sets), null)
  assert.equal(meantSlug('set', '../../etc/passwd', sets), null)
  assert.equal(meantSlug('set', undefined, sets), null)
  assert.equal(meantSlug('set', 'ash-prime-set', []), null)
})

const elements = node => [node, ...(node.children ?? []).flatMap(elements)]
for (const page of ['portfolio', 'vault', 'goals', 'ledger', 'riven-value', 'set/[[set]]', 'relic/[[relic]]']) {
  test(`${page}: the picker finds an item by its local and by its English name`, async () => {
    const { template } = parse(await readFile(new URL(`../app/pages/${page}.vue`, import.meta.url), 'utf8')).descriptor
    const picker = elements(parseHtml(template.content)).find(node => node.tag === 'v-autocomplete')
    const keys = picker.props.find(prop => prop.arg?.content === 'filter-keys')?.exp.content
    assert.equal(keys, 'ITEM_FILTER_KEYS')
    const nova = { title: 'Нова Прайм: Комплект', raw: { item_name: 'Nova Prime Set' } }
    const find = query => filterItems([[nova, nova]], query, { filterKeys: ITEM_FILTER_KEYS, filterMode: 'intersection' }).length
    assert.deepEqual([find('nova'), find('нова'), find('rhino')], [1, 1, 0])
  })
}

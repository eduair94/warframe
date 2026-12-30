import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as vue from 'vue'
import { catalogueAddress, routeNeedsCatalogue, routeNeedsItemNames } from '../app/utils/catalogue.ts'
import { meantSlug } from '../app/utils/entity-slug.ts'

const source = await readFile(new URL('../app/composables/useCataloguePicker.ts', import.meta.url), 'utf8')
const code = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText

function setup({ allItems = [], answer = [], isHydrating = false } = {}) {
  const items = vue.reactive({ allItems, requested: false, failed: false, requestCatalogue() { this.requested = true } })
  const asked = []
  const context = {
    exports: {}, computed: vue.computed, useItemsStore: () => items, useI18n: () => ({ t: key => key }),
    useApiBase: () => 'https://api.test/', useNuxtApp: () => ({ isHydrating }),
    require: id => ({
      '~/utils/catalogue': { catalogueAddress }, '~/utils/entity-slug': { meantSlug },
      '~/utils/market-fetch': { fetchMarketData: async (url) => { asked.push(url); if (answer instanceof Error) throw answer; return answer } },
    })[id],
  }
  runInNewContext(code, context)
  return { items, asked, ...context.exports.useCataloguePicker() }
}

test('the page of an item ships without the catalogue, its picker with it, and both with the names', () => {
  for (const [route, param] of [['set-set___es', 'set'], ['relic-relic___en', 'relic']]) {
    assert.equal(routeNeedsCatalogue(route, { [param]: 'something' }), false)
    for (const params of [undefined, {}, { [param]: '' }, { [param]: undefined }]) assert.equal(routeNeedsCatalogue(route, params), true)
    assert.equal(routeNeedsItemNames(route), true)
  }
  assert.equal(routeNeedsCatalogue('index___en', { set: 'x' }), true)
})

test('the search box asks for the items when it is used, once, and says why its list is empty', () => {
  const { items, pickerProps } = setup()
  assert.deepEqual([pickerProps.value.loading, items.requested], [false, false])
  pickerProps.value['onUpdate:focused'](false)
  assert.equal(items.requested, false)
  pickerProps.value['onUpdate:focused'](true)
  assert.deepEqual([pickerProps.value.loading, pickerProps.value.noDataText], [true, 'marketFreshness.loading'])
  Object.assign(items, { requested: false, failed: true })
  assert.equal(pickerProps.value.noDataText, 'marketFreshness.loadError')
  Object.assign(items, { allItems: [{ url_name: 'ash_prime_set' }], failed: false })
  assert.equal(pickerProps.value.noDataText, undefined)
  pickerProps.value['onUpdate:focused'](true)
  assert.equal(items.requested, false)
})

test('an address written another way finds its item, reading the catalogue only when it is not here', async () => {
  const known = [{ url_name: 'ash_prime_set' }]
  const far = setup({ answer: known })
  assert.equal(await far.meantItem('set', 'Ash Prime'), 'ash_prime_set')
  assert.deepEqual(far.asked, ['https://api.test/?schema=rank-prices-v1'])
  const near = setup({ allItems: known })
  assert.equal(await near.meantItem('set', 'Ash Prime'), 'ash_prime_set')
  assert.equal(await near.meantItem('set', 'nothing'), null)
  assert.deepEqual(near.asked, [])
  assert.equal(await setup({ answer: new Error('down') }).meantItem('set', 'Ash Prime'), null)
  const again = setup({ answer: known, isHydrating: true })
  assert.equal(await again.meantItem('set', 'Ash Prime'), null)
  assert.deepEqual(again.asked, [])
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { parse } from '@vue/compiler-sfc'
import { computed, ref } from 'vue'
import { compile, declarations } from './helpers/locale-routing.mjs'

function board(page, names, state) {
  const source = parse(readFileSync(new URL(`../app/pages/${page}.vue`, import.meta.url), 'utf8')).descriptor.scriptSetup.content
  const context = { exports: {}, computed, t: key => key, categoryOf: () => 'Mod', localItemName: item => item.item_name,
    category: ref('All'), search: ref(''), tradedFirst: sort => sort, ...state }
  runInNewContext(compile(declarations(source, [...names, 'emptyMessage'])) + '\nexports.message = emptyMessage;', context)
  return { search: context.search, message: context.exports.message }
}

test('a search that matches nothing is not reported as missing history', () => {
  const rising = { item_name: 'Ash Prime Set', change7d: 4 }
  const flat = { item_name: 'Loki Prime Set', change7d: 0 }
  const movers = items => board('movers', [], { items: ref(items), mode: ref('gainers'), changeKey: ref('change7d'), timeframeLabel: ref('7d') })
  assert.equal(movers([rising]).message.value, 'movers.empty.volume')
  assert.equal(movers([{ item_name: 'New', change7d: null }]).message.value, 'movers.empty.history')
  assert.equal(board('timing', [], { signalItems: ref([rising]) }).message.value, 'volatility.empty.noMatch')
  assert.equal(board('timing', [], { signalItems: ref([]) }).message.value, 'timing.empty')
  const spikes = board('vault-spikes', ['matching'], { vaultedPrimes: ref([rising, flat]) })
  spikes.search.value = 'loki'
  assert.equal(spikes.message.value, 'vaultSpikes.empty', 'it exists, it is only not climbing')
  spikes.search.value = 'zzz'
  assert.equal(spikes.message.value, 'volatility.empty.noMatch')
  const worth = board('vaulted-worth', ['matching'], { decorated: ref([{ ...rising, _verdict: 'wait' }]), verdictFilter: ref('buy') })
  worth.search.value = 'ash'
  assert.equal(worth.message.value, 'vaultedWorth.empty', 'another verdict has it')
  worth.search.value = 'zzz'
  assert.equal(worth.message.value, 'volatility.empty.noMatch')
})

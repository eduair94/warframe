import assert from 'node:assert/strict'
import test from 'node:test'
import { tsImport } from 'tsx/esm/api'

const { queryOption } = await tsImport('../app/utils/query-params.ts', import.meta.url)

test('a link with an option the page does not know keeps its default', () => {
  const sorts = Object.keys({ eff: 1, name: 1 })
  assert.equal(queryOption('name', 'str', sorts), 'name')
  // `accessors['__proto__']` exists in every object and is not a function: this one answered 500.
  for (const bad of ['__proto__', 'constructor', 'zzz', '']) assert.equal(queryOption(bad, 'str', sorts), undefined)
  assert.equal(queryOption('serration', 'str'), 'serration')
  assert.deepEqual(['5', '-5', '', 'abc', '1e999'].map(value => queryOption(value, 'num')), [5, -5, null, undefined, undefined])
  assert.deepEqual(['1', 'true', '0'].map(value => queryOption(value, 'bool')), [true, true, false])
  assert.deepEqual(queryOption('Aura,,Rare', 'csv'), ['Aura', 'Rare'])
  assert.deepEqual(queryOption('Aura,zzz,constructor', 'csv', ['Aura', 'Stance']), ['Aura'])
})

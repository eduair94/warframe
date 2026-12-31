import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { tsImport } from 'tsx/esm/api'
import ts from 'typescript'

const { countUpTo, rowIsValid, MAX_UNITS } = await tsImport('../app/utils/form-validity.ts', import.meta.url)
const press = (...valid) => {
  const asked = []
  const inputs = valid.map((ok, i) => ({ reportValidity: () => { asked.push(i); return ok } }))
  const button = { closest: row => row === '.row' ? { querySelectorAll: () => inputs } : null }
  return { ok: rowIsValid({ currentTarget: button }, '.row'), asked }
}

test('a row is sent only when every box is fine, and the reader is shown the first that is not', () => {
  assert.deepEqual(press(true, true), { ok: true, asked: [0, 1] })
  assert.deepEqual(press(true, false, false), { ok: false, asked: [0, 1] })
})

test('an impossible count keeps the saved one, an empty box is zero', () => {
  assert.deepEqual(['', '0', '12', '2.4', 99].map(value => countUpTo(value, 99)), [0, 0, 12, 2, 99])
  assert.deepEqual(['-5', '1e99', '100', 'x', NaN].map(value => countUpTo(value, 99)), [null, null, null, null, null])
})

test('typing in the quantity of the vault never drops the row with its cost and its note', async () => {
  const page = await readFile(new URL('../app/pages/vault.vue', import.meta.url), 'utf8')
  const code = page.replaceAll('\r\n', '\n').match(/\nfunction commitQty\([\s\S]*?\n}\n/)[0]
  const saved = []
  const row = { url_name: 'ash_prime_set', item_name: 'Ash Prime Set', qty: 4 }
  const context = { countUpTo, MAX_UNITS, qtyDraft: { value: {} }, trackAction: () => {}, ud: { setVaultQty: (_, qty) => saved.push(qty) } }
  runInNewContext(ts.transpile(code), context)
  for (const typed of ['0', '0.2', '', ' ', '-3', '1e9', 'x', '4']) {
    context.qtyDraft.value = { ash_prime_set: typed }
    context.commitQty(row)
    assert.deepEqual(saved, [], JSON.stringify(typed))
    assert.deepEqual({ ...context.qtyDraft.value }, {}, 'the box goes back to the saved number')
  }
  for (const typed of ['1', '12', '2.4']) {
    context.qtyDraft.value = { ash_prime_set: typed }
    context.commitQty(row)
  }
  assert.deepEqual(saved, [1, 12, 2])
})

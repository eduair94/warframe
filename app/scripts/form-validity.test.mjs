import assert from 'node:assert/strict'
import test from 'node:test'
import { tsImport } from 'tsx/esm/api'

const { countUpTo, rowIsValid } = await tsImport('../app/utils/form-validity.ts', import.meta.url)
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

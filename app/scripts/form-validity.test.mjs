import assert from 'node:assert/strict'
import test from 'node:test'
import { tsImport } from 'tsx/esm/api'

const { rowIsValid } = await tsImport('../app/utils/form-validity.ts', import.meta.url)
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

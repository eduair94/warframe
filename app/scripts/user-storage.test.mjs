import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { afterEach, test } from 'node:test'
import { readUserData, STORAGE_KEYS } from '../app/utils/userStorage.ts'

const store = values => {
  globalThis.window = { localStorage: { getItem: key => values[key] ?? null } }
}
afterEach(() => { delete globalThis.window })

test('stored data with the wrong shape reads as empty, and one wrong entry does not hide the good ones', () => {
  store({
    [STORAGE_KEYS.watchlist]: '{"ash_prime_set":{"url_name":"ash_prime_set"},"broken":null,"also":"text"}',
    [STORAGE_KEYS.vault]: '"text"',
    [STORAGE_KEYS.goals]: '{"a":1}',
    [STORAGE_KEYS.trades]: '[null,{"id":"1"},7]',
    [STORAGE_KEYS.foundry]: '{"items":{"Ninja":{"built":true}},"resources":[],"excluded":null,"updatedAt":"2026-12-01"}',
    [STORAGE_KEYS.settings]: '[3]',
  })
  const { updatedAt, ...data } = readUserData()
  assert.ok(updatedAt)
  assert.deepEqual(data, {
    watchlist: { ash_prime_set: { url_name: 'ash_prime_set' } },
    vault: {},
    goals: [],
    trades: [{ id: '1' }],
    foundry: { items: { Ninja: { built: true } }, resources: {}, counters: {}, excluded: [], updatedAt: '2026-12-01' },
    settings: {},
  })
})

test('blocked storage reads as empty', () => {
  globalThis.window = { get localStorage() { throw new Error('SecurityError') } }
  const { watchlist, goals } = readUserData()
  assert.deepEqual({ watchlist, goals }, { watchlist: {}, goals: [] })
})

test('pages never read storage directly: with cookies blocked that throws and replaces the page with the error screen', async () => {
  const dir = new URL('../app/pages/', import.meta.url)
  for (const file of (await readdir(dir, { recursive: true })).filter(name => name.endsWith('.vue'))) {
    const url = new URL(file.replaceAll('\\', '/').replaceAll('[', '%5B').replaceAll(']', '%5D'), dir)
    assert.doesNotMatch(await readFile(url, 'utf8'), /\b(?:local|session)Storage\.(?:get|set|remove)Item/, file)
  }
})

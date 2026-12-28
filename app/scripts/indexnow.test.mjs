import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { changedUrls, routeOf } from '../../scripts/indexnow.mjs'

test('content files map to their route and shared code maps to nothing', () => {
  assert.equal(routeOf('app/app/pages/circuit.vue'), '/circuit')
  assert.equal(routeOf('app/app/pages/index.vue'), '/')
  assert.equal(routeOf('app/app/data/guides/farmIndex.ts'), '/guides/farming')
  assert.equal(routeOf('app/i18n/messages/relicFarming.ts'), '/relic-farming')
  for (const file of ['app/app/pages/set/[[set]].vue', 'app/app/assets/analytics.css', 'server.ts', '']) {
    assert.equal(routeOf(file), null, file)
  }
})

test('every language version in the sitemap is submitted, and nothing outside it', () => {
  const site = 'https://a.test'
  const sitemap = [`${site}/`, `${site}/es`, `${site}/circuit`, `${site}/zh-hans/circuit`, `${site}/endo`]
  assert.deepEqual(changedUrls(['app/app/pages/circuit.vue', 'app/app/pages/account.vue'], sitemap),
    [`${site}/circuit`, `${site}/zh-hans/circuit`])
  assert.deepEqual(changedUrls(['app/i18n/messages/home.ts'], sitemap), [`${site}/`, `${site}/es`])
})

test('the key file the engines read matches the key the script sends', () => {
  const key = readFileSync(new URL('../../scripts/indexnow.mjs', import.meta.url), 'utf8').match(/KEY = '(\w+)'/)[1]
  assert.equal(readFileSync(new URL(`../public/${key}.txt`, import.meta.url), 'utf8'), key)
})

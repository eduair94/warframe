import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { isLocalCopy } from '../app/utils/local-copy.ts'

test('a copy on a machine or a private network is local; every public address is measured', () => {
  for (const host of ['localhost', 'app.localhost', '127.0.0.1', '127.1.2.3', '[::1]', '0.0.0.0', '10.0.0.7', '192.168.0.20', '172.16.4.1', 'omen.local', '', 'omen17', 'localhost.', 'router.lan', '100.100.4.5', '169.254.1.2', '[fe80::1]', '[fd00::1]'])
    assert.equal(isLocalCopy(host), true, host)
  for (const host of ['tennoledger.com', 'www.tennoledger.com', 'warframe-app.digitalshopuy.com', 'localhost.example.com', '10.example.com', '172.32.0.1', '127.0.0.1.nip.io', 'translate.goog', 'tennoledger.com.', '100.63.0.1', '100.128.0.1', '[2606:4700::1]'])
    assert.equal(isLocalCopy(host), false, host)
})

// Runs the plugin itself: the check has to come before the first event and before the tag.
test('on a local copy the analytics plugin starts nothing', async () => {
  const source = await readFile(new URL('../app/plugins/analytics.client.ts', import.meta.url), 'utf8')
  const { transform } = await import('esbuild')
  const { code } = await transform(source.replace(/^import .*$/gm, '').replaceAll('import.meta.client', 'true'), { loader: 'ts', format: 'cjs' })
  const run = (hostname) => {
    const touched = []
    const win = { location: { hostname }, innerWidth: 1200, addEventListener: (type) => touched.push(type) }
    const module = { exports: {} }
    new Function('module', 'exports', 'defineNuxtPlugin', 'isLocalCopy', 'window', 'document', 'navigator', 'useRouter', 'useGtag', 'useRuntimeConfig', 'setUserProperties', 'trackEvent', 'toolFromPath', 'flushPendingEvents', code)(
      module, module.exports, (setup) => setup, isLocalCopy, win, win, {},
      () => ({ currentRoute: { value: { path: '/' } } }), () => ({ initialize: () => touched.push('tag') }), () => ({ public: {} }),
      () => touched.push('properties'), () => touched.push('event'), () => 'home', () => {})
    module.exports.default({ hook: (name) => touched.push(name), $i18n: { locale: { value: 'en' } } })
    return touched
  }
  assert.deepEqual(run('127.0.0.1'), [])
  assert.ok(run('tennoledger.com').includes('properties'))
})

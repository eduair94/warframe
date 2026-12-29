import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import * as vue from 'vue'
import { compile } from './helpers/locale-routing.mjs'

const source = compile(await readFile(new URL('../app/composables/useSiteOrigin.ts', import.meta.url), 'utf8')).replaceAll('import.meta.client', 'true')

// nuxt-site-config's own useSiteConfig fills a reactive object from a watchEffect.
function useSiteConfig() {
  const config = vue.reactive({})
  vue.watchEffect(() => Object.assign(config, { url: 'https://site.test/' }))
  return config
}

function originIn(scope) {
  const context = { exports: {}, useSiteConfig, window: { location: { origin: 'https://browser.test' } } }
  runInNewContext(source, context)
  return scope.run(() => context.exports.useSiteOrigin())
}

test('the site address has no trailing slash', () => {
  assert.equal(originIn(vue.effectScope()), 'https://site.test')
})

test('a page the visitor already left still gets an address', () => {
  const scope = vue.effectScope()
  let origin
  // A page's setup resumes after `await` inside its own scope, which is stopped by then.
  scope.run(() => { scope.stop(); origin = originIn({ run: (fn) => fn() }) })
  assert.equal(origin, 'https://browser.test')
})

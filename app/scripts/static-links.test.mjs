import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { compile, createLocalizedRouting, locales } from './helpers/locale-routing.mjs'

const code = compile(await readFile(new URL('../app/plugins/static-links.ts', import.meta.url), 'utf8'))
const paths = ['/', '/live', '/guides', '/guides/forma', '/set/:set()?', '/tools/:slug()', '/:rest(.*)*']
const install = router => runInNewContext(code, { exports: {}, defineNuxtPlugin: run => run(), useRouter: () => router })
const plain = ({ matched, ...route }) => ({ ...route, params: { ...route.params }, query: { ...route.query }, matched: matched.map(record => record.path) })

test('a link leads to the same place with the shortcut, in every language', async () => {
  for (const locale of locales) {
    const [before, after] = await Promise.all([1, 2].map(() => createLocalizedRouting(locale, paths)))
    install(after.router)
    const prefix = locale === 'en' ? '' : `/${locale}`
    for (const page of ['/', '/live', '/live/', '/LIVE', '/guides/forma', '/set', '/set/ash_prime_set', '/tools/best', '/nothing', '/live?q=a%20b&x=1#top', 'live']) {
      const address = page === '/' && prefix ? prefix : prefix + page
      for (const to of [address, { path: address }, { path: address, query: { q: 'rhino', n: 2 }, hash: '#a b' }, { path: address, name: undefined }]) {
        assert.deepEqual(plain(after.router.resolve(to)), plain(before.router.resolve(to)), JSON.stringify(to))
      }
      assert.equal(after.localePath(page), before.localePath(page), `${locale} ${page}`)
    }
  }
})

test('from the page of an item, its parameter does not reach the links', async () => {
  const { router } = await createLocalizedRouting('en', paths)
  install(router)
  await router.push('/set/ash_prime_set')
  assert.deepEqual([router.resolve('/live').params, router.resolve('/set').href], [{}, '/set'])
})

test('a known address is asked for by name, the others as they are', async () => {
  const { router } = await createLocalizedRouting('en', paths)
  const asked = []
  const own = router.resolve
  router.resolve = (to, from) => { asked.push(to); return own(to, from) }
  install(router)
  for (const to of ['/live', { path: '/live' }, '/set/x', { name: 'page-1___en' }]) router.resolve(to)
  assert.deepEqual(asked.map(to => to.name ?? to), ['page-1___en', 'page-1___en', '/set/x', 'page-1___en'])
})

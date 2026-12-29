import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { MOVED_KEYS, OLD_APP_HOST, handoffPage, planMove } from '../server/utils/site-move.ts'
import { MOVE_CATCH_SCRIPT, MOVE_FLAG, MOVE_STASH, MOVED_PUSH_DEVICE, importMovedData } from '../app/utils/moved-data.ts'
import { STORAGE_KEYS } from '../app/utils/userStorage.ts'

const SITE = 'https://tennoledger.com'
const browser = { method: 'GET', host: OLD_APP_HOST, path: '/es/flip?a=1', secFetchDest: 'document', secFetchSite: 'cross-site', userAgent: 'Mozilla/5.0 Chrome/140' }
const plan = (change) => planMove({ ...browser, ...change }, SITE)

function storage(initial = {}) {
  const data = new Map(Object.entries(initial))
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
    json: (key) => JSON.parse(data.get(key))
  }
}

test('old addresses and www go to the same page of the new site', () => {
  const to = `${SITE}/es/flip?a=1`
  assert.deepEqual(plan({}), { kind: 'redirect', to })
  assert.deepEqual(plan({ host: 'www.tennoledger.com', secFetchSite: 'none' }), { kind: 'redirect', to })
  assert.deepEqual(plan({ method: 'HEAD', secFetchSite: 'none' }), { kind: 'redirect', to })
  assert.deepEqual(plan({ userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1)', secFetchSite: 'none' }), { kind: 'redirect', to })
  assert.deepEqual(plan({ secFetchDest: undefined, secFetchSite: undefined }), { kind: 'redirect', to })
})

test('the new site, other hosts, data and posts are left alone', () => {
  for (const change of [
    { host: 'tennoledger.com' }, { host: 'localhost:3312' }, { host: '127.0.0.1:3312' }, { host: '' },
    { method: 'POST' }, { path: '/api/site-reviews' }, { path: '/_nuxt/a.js' }, { path: '/live-io/?EIO=4' }, { path: '/__/auth/handler?x=1' }
  ]) assert.deepEqual(plan(change), { kind: 'none' }, JSON.stringify(change))
  assert.equal(plan({ path: '/apiary' }).kind, 'redirect')
})

test('a redirect never leaves the site', () => {
  for (const path of ['//evil.test/x', '/\\evil.test/x', '///evil.test/x', '/@evil.test', '/.evil.test']) {
    assert.equal(new URL(plan({ path }).to).origin, SITE, path)
  }
})

test('only a browser that may hold data gets the page that carries it', () => {
  assert.equal(plan({ secFetchSite: 'none' }).kind, 'handoff')
  assert.equal(plan({ secFetchSite: 'same-origin' }).kind, 'handoff')
  assert.equal(plan({ cookie: 'x=1; _ga=GA1.1.2.3' }).kind, 'handoff')
  assert.equal(plan({ cookie: 'x_ga=1' }).kind, 'redirect')
})

test('the moved keys are the keys the tools are stored under', () => {
  assert.deepEqual([...MOVED_KEYS].sort(), Object.values(STORAGE_KEYS).sort())
})

/** Runs the real scripts of both sides, the way the browser does. */
function move(oldData, { referrer = `https://${OLD_APP_HOST}/`, hash = '', local = storage() } = {}) {
  const script = handoffPage(`${SITE}/vault?a=1&b=</script>`).match(/<script>([\s\S]*?)<\/script>/)[1]
  let target
  runInNewContext(script, { localStorage: storage(oldData), location: { hash, replace: (url) => { target = new URL(url) } } })
  const session = storage()
  const replaced = []
  runInNewContext(MOVE_CATCH_SCRIPT, {
    location: target, sessionStorage: session, document: { referrer },
    history: { state: null, replaceState: (_state, _title, url) => replaced.push(url) }
  })
  return { target, replaced, session, local, moved: importMovedData(local, session) }
}

const old = {
  warframe_portfolio_v1: JSON.stringify({ ash: { url_name: 'ash', alertBelow: 50 }, volt: { url_name: 'volt' } }),
  warframe_goals_v1: JSON.stringify([{ id: 'a', n: 1 }, { id: 'b', n: 1 }]),
  warframe_foundry_v1: JSON.stringify({ items: { Ninja: { built: true } }, resources: { Ferrite: 5 }, counters: { missions: 3 }, excluded: ['X'] }),
  wf_auth_hint: '1'
}

test('the lists arrive, the address is cleaned and nothing else travels', () => {
  const { local, moved, replaced, target } = move(old)
  assert.equal(moved, 3)
  assert.deepEqual(replaced, ['/vault?a=1&b=%3C/script%3E'])
  assert.equal(target.hash.includes('auth_hint'), false)
  assert.equal(local.json('warframe_portfolio_v1').ash.alertBelow, 50)
  assert.equal(local.json('warframe_foundry_v1').resources.Ferrite, 5)
  assert.equal(local.getItem(MOVE_FLAG), '1')
})

test('what the new site already holds wins, and the lists are only taken once', () => {
  const local = storage({
    warframe_portfolio_v1: JSON.stringify({ ash: { url_name: 'ash', alertBelow: 70 } }),
    warframe_goals_v1: JSON.stringify([{ id: 'b', n: 2 }])
  })
  move(old, { local })
  assert.equal(local.json('warframe_portfolio_v1').ash.alertBelow, 70)
  assert.ok(local.json('warframe_portfolio_v1').volt)
  assert.deepEqual(local.json('warframe_goals_v1'), [{ id: 'b', n: 2 }, { id: 'a', n: 1 }])
  local.setItem('warframe_goals_v1', '[]')
  assert.equal(move(old, { local }).moved, 0)
  assert.equal(local.getItem('warframe_goals_v1'), '[]')
})

test('the old push registration travels under its own name, so this browser gets a new one', () => {
  const { local } = move({ wf_push_device: 'device-1' })
  assert.equal(local.getItem(MOVED_PUSH_DEVICE), 'device-1')
  assert.equal(local.getItem('wf_push_device'), null)
})

test('another site cannot write into the storage, and broken data changes nothing', () => {
  const forged = move(old, { referrer: 'https://evil.test/' })
  assert.equal(forged.moved, 0)
  assert.equal(forged.replaced.length, 1)
  assert.equal(forged.session.getItem(MOVE_STASH), null)
  const broken = move({ warframe_portfolio_v1: '[1,2]', warframe_goals_v1: '{"a":1}', warframe_vault_v1: 'nope' })
  assert.equal(broken.moved, 0)
  assert.equal(broken.local.getItem('warframe_portfolio_v1'), null)
})

test('without data the visitor keeps the section link they followed', () => {
  assert.equal(move({}, { hash: '#faq' }).target.hash, '#faq')
})

test('no page still points at the old address', async () => {
  for (const file of ['public/robots.txt', '../ecosystem.config.js', 'ecosystem.config.js', '../scripts/indexnow.mjs', 'app/components/OgImage/Void.takumi.vue']) {
    const text = await readFile(new URL(`../${file}`, import.meta.url), 'utf8')
    assert.equal(text.includes(OLD_APP_HOST), false, file)
  }
})

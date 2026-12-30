// Read-only production check: node scripts/check-site-migration.mjs
// Run after deployment, not as an offline CI gate. No browser cookies are sent.
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { createRequire } from 'node:module'

const require = createRequire(new URL('../app/package.json', import.meta.url))
const { parse } = require('@vue/compiler-dom')
const origin = 'https://tennoledger.com'
const previous = 'https://warframe-app.digitalshopuy.com'
const nodes = node => [node, ...(node.children ?? []).flatMap(nodes)]
const attr = (node, key) => node.props?.find(prop => prop.name === key)?.value?.content
const locations = xml => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match => match[1])

async function get(url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, {
        redirect: 'manual',
        headers: { 'user-agent': 'TennoLedger-MigrationCheck/1.0' },
        signal: AbortSignal.timeout(20000),
      })
      const body = await response.text()
      if (response.status >= 500 && attempt < 2) {
        console.warn(`Retry ${attempt + 1}: ${url} returned ${response.status}`)
        await delay(1000)
        continue
      }
      return { response, body }
    } catch (error) {
      if (attempt === 2) throw error
      console.warn(`Retry ${attempt + 1}: transport failure for ${url}`)
      await delay(1000)
    }
  }
}

const paths = ['/', '/es/guides/quests', '/ja/guides/forma']
for (const path of paths) {
  for (const host of [previous, 'https://www.tennoledger.com']) {
    const query = '?migration-check=1'
    const { response } = await get(host + path + query)
    assert.equal(response.status, 301, host + path)
    assert.equal(response.headers.get('location'), origin + path + query)
  }
  const { response, body } = await get(origin + path)
  assert.equal(response.status, 200, path)
  const tree = nodes(parse(body))
  const canonical = tree.filter(node => node.tag === 'link' && attr(node, 'rel') === 'canonical')
  assert.equal(canonical.length, 1, path)
  assert.equal(attr(canonical[0], 'href'), origin + (path === '/' ? '' : path))
  const alternates = tree.filter(node => node.tag === 'link' && attr(node, 'hreflang'))
  assert.ok(alternates.length >= 13, path)
  for (const alternate of alternates) assert.equal(new URL(attr(alternate, 'href')).origin, origin)
  assert.equal(tree.filter(node => node.tag === 'h1').length, 1, path)
  console.log(`PASS redirects, canonical, hreflang and heading: ${path}`)
}

const robots = await get(origin + '/robots.txt')
assert.equal(robots.response.status, 200)
assert.ok(robots.body.includes('Sitemap: ' + origin + '/sitemap_index.xml'))
assert.ok(!robots.body.includes(previous))
assert.ok(!/^Disallow:\s*\/\s*$/im.test(robots.body))
const index = await get(origin + '/sitemap_index.xml')
assert.equal(index.response.status, 200)
const sitemaps = locations(index.body)
assert.equal(sitemaps.length, 13)
assert.equal(new Set(sitemaps).size, 13)
for (const url of sitemaps) {
  assert.equal(new URL(url).origin, origin)
  const sitemap = await get(url)
  assert.equal(sitemap.response.status, 200, url)
  const pages = locations(sitemap.body)
  assert.ok(pages.length > 0, url)
  assert.equal(new Set(pages).size, pages.length, url)
  for (const page of pages) assert.equal(new URL(page).origin, origin)
  // Alternate links must migrate as well as the primary <loc> entries.
  assert.ok(!sitemap.body.includes(previous), url)
  console.log(`PASS sitemap: ${url} (${pages.length} URLs)`)
}
console.log(JSON.stringify({ checked: new Date().toISOString(), passed: true, redirects: 6, pages: 3, sitemaps: 13 }))

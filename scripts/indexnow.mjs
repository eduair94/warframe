#!/usr/bin/env node
/**
 * Tells Bing, Yandex and the other IndexNow engines which pages a deploy changed.
 *
 *   node scripts/indexnow.mjs <base> <head>            # submit
 *   node scripts/indexnow.mjs <base> <head> --dry-run  # only print the URLs
 *
 * The protocol is for changed pages, not for the whole site, so only the files
 * that hold one page's content are mapped; shared code submits nothing. Prices
 * change all the time and are left to the sitemap. A URL is sent only if the
 * live sitemap lists it, which keeps private and noindex pages out.
 */
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const SITE = 'https://warframe-app.digitalshopuy.com'
/** Public by design: the engines read it from /<key>.txt (app/public). */
const KEY = '8e510df8938820491a92273af0323c1c'

const kebab = (name) => name.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())

/** The unprefixed route whose content lives in this file, or null. */
export function routeOf(file) {
  let match = file.match(/^app\/app\/pages\/([^[]+)\.vue$/)
  if (match) return '/' + match[1].replace(/(^|\/)index$/, '')
  match = file.match(/^app\/app\/data\/guides\/([\w-]+)\.ts$/)
  if (match) return '/guides/' + (match[1] === 'farmIndex' ? 'farming' : match[1])
  match = file.match(/^app\/app\/data\/(circuit|creators|faq)\.ts$/)
  if (match) return '/' + match[1]
  match = file.match(/^app\/i18n\/messages\/(\w+)\.ts$/)
  if (match) return match[1] === 'home' ? '/' : '/' + kebab(match[1])
  return null
}

/** Every language version of the changed routes that the sitemap lists. */
export function changedUrls(files, sitemapUrls) {
  const routes = new Set(files.map(routeOf).filter(Boolean).map((r) => r.replace(/(.)\/$/, '$1')))
  return [...new Set(sitemapUrls)].filter((url) => {
    const path = new URL(url).pathname.replace(/^\/(es|pt|de|fr|ru|ko|ja|zh-hans|zh-hant|pl|it|uk)(?=\/|$)/, '')
    return routes.has(path.replace(/(.)\/$/, '$1') || '/')
  })
}

async function locs(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) })
  if (!response.ok) throw new Error(`${url} -> HTTP ${response.status}`)
  return [...(await response.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])
}

async function main([base, head = 'HEAD', flag]) {
  const files = execFileSync('git', ['diff', '--name-only', base, head], { encoding: 'utf8' }).split('\n')
  if (!files.some(routeOf)) return console.log('No page content changed.')
  const urls = changedUrls(files, (await Promise.all((await locs(`${SITE}/sitemap_index.xml`)).map(locs))).flat())
  console.log(`${urls.length} URL(s)\n${urls.join('\n')}`)
  if (!urls.length || flag === '--dry-run') return
  const response = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ host: new URL(SITE).host, key: KEY, urlList: urls }),
    signal: AbortSignal.timeout(30_000)
  })
  console.log(`IndexNow -> HTTP ${response.status}`)
  if (!response.ok) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2))

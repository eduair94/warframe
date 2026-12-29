/**
 * The site moved from warframe-app.digitalshopuy.com to tennoledger.com (2026-12-29).
 *
 * Every page of an old address answers 301 to the same path on the new one, which is
 * what search engines need. Browser storage does not follow a redirect, though: the
 * vault, ledger, goals and alerts of a returning visitor live in the old origin. A
 * browser that may hold them gets a tiny page instead, which reads them and carries
 * them in the address fragment (never sent to a server) to the same place.
 * app/utils/moved-data.ts reads them on the other side.
 */

export const OLD_APP_HOST = 'warframe-app.digitalshopuy.com'

export interface MoveRequest {
  method: string
  host: string
  /** Path and query, as received. */
  path: string
  cookie?: string
  secFetchDest?: string
  secFetchSite?: string
  userAgent?: string
}

export type Move =
  | { kind: 'none' }
  | { kind: 'redirect'; to: string }
  | { kind: 'handoff'; to: string }

/** Not pages: the running app's data, assets, the live socket and the sign-in helper. */
const NOT_PAGES = /^\/(?:api|_nuxt|_ipx|_og|__og-image__|live-io|__)(?:\/|$|\?)/

/** Left by the old site in every browser that used it (analytics, language choice). */
const KNOWN_VISITOR = /(?:^|;\s*)(?:_ga|_clck|wf_locale_pref)=/

const CRAWLER = /bot|crawl|spider|slurp|preview|lighthouse|headless/i

export function planMove(request: MoveRequest, siteOrigin: string): Move {
  const host = request.host.toLowerCase().replace(/:\d+$/, '')
  const site = new URL(siteOrigin)
  const old = host === OLD_APP_HOST
  if (host === site.hostname || (!old && host !== `www.${site.hostname}`)) return { kind: 'none' }
  if (request.method !== 'GET' && request.method !== 'HEAD') return { kind: 'none' }
  if (NOT_PAGES.test(request.path)) return { kind: 'none' }

  // Joined, not resolved: `//evil.test` as a path must stay a path of this site.
  const to = site.origin + '/' + request.path.replace(/^[/\\]+/, '')
  const mayHoldData = old
    && request.method === 'GET'
    && request.secFetchDest === 'document'
    && !CRAWLER.test(request.userAgent || '')
    // A typed address, a bookmark or the installed app, or a browser the site already knows.
    && (request.secFetchSite !== 'cross-site' || KNOWN_VISITOR.test(request.cookie || ''))
  return { kind: mayHoldData ? 'handoff' : 'redirect', to }
}

/** The stored tools, by the keys of app/utils/userStorage.ts. */
export const MOVED_KEYS = [
  'warframe_portfolio_v1',
  'warframe_vault_v1',
  'warframe_goals_v1',
  'warframe_trades_v1',
  'warframe_foundry_v1',
  'warframe_settings_v1'
] as const

/** The old address's push registration (app/composables/usePushAlerts.ts), to end it from the new one. */
export const PUSH_DEVICE_KEY = 'wf_push_device'

const inScript = (value: unknown) => JSON.stringify(value).replace(/</g, '\\u003c')

export function handoffPage(to: string): string {
  const href = to.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="referrer" content="origin">
<title>Tenno Ledger</title>
<link rel="canonical" href="${href}">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0c16;color:#e7cf95;font:600 18px system-ui,sans-serif}a{color:inherit}</style>
<script>
(function () {
  var to = ${inScript(to)}, hash = location.hash
  try {
    var keys = ${inScript(MOVED_KEYS)}, data = {}, found = false
    keys.forEach(function (key) {
      var value = localStorage.getItem(key)
      if (value) { data[key] = value; found = true }
    })
    var device = localStorage.getItem(${inScript(PUSH_DEVICE_KEY)})
    if (device) { data[${inScript(PUSH_DEVICE_KEY)}] = device; found = true }
    if (found) hash = '#wf-move=' + encodeURIComponent(JSON.stringify(data))
  } catch (e) {}
  location.replace(to + hash)
})()
</script>
</head>
<body><a href="${href}">tennoledger.com</a></body>
</html>
`
}

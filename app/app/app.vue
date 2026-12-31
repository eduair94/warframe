<template>
  <NuxtLayout>
    <!-- Only where the catalogue is kept fresh: elsewhere an old copy would accuse prices that were just read. -->
    <MarketFreshnessNotice v-if="currentNeedsCatalogue" />
    <NuxtPage />
  </NuxtLayout>
  <!-- Global route-loading overlay (#spinner-wrapper). Shown on navigation by
       plugins/nav-loading.client.ts and hidden by each page on mount — the
       Nuxt 4 equivalent of the old Nuxt 2 `loading` component. -->
  <LoadingBar />
  <!-- Injects the PWA web-manifest link tag into head (@vite-pwa/nuxt component; renderless). -->
  <VitePwaManifest />
</template>

<script setup lang="ts">
import { fetchMarketData } from '~/utils/market-fetch'
import type { PackedCatalogue } from '~/utils/catalogue'
import type { WarframeItem } from './stores/items'

// server -> internal origin (no Cloudflare round-trip for the ~2MB SSR fetch),
// client -> public apiURL. See composables/useApiBase.ts.
const base = useApiBase()
const catalogueUrl = catalogueAddress(base)
const items = useItemsStore()
useMarketClock()
const translations = useTranslationsStore()
const { locale } = useI18n()
// Resolved before the top-level await below so it still runs inside setup's
// synchronous Nuxt context.
const { trackAction, trackLocaleChange } = useAnalytics()

// ---- Structured data (JSON-LD) --------------------------------------------
// WebSite + WebApplication describing the tool, so Google / AI answer engines
// can identify and cite it. Use the same configured site origin as canonicals:
// prerendering and cache-warming requests can otherwise publish localhost URLs.
// `<` is escaped to keep the inline script safe.
const origin = useSiteOrigin()
const ORG_ID = origin + '/#org'
const AUTHOR = {
  '@type': 'Person',
  name: 'Eduardo Airaudo',
  url: 'https://www.linkedin.com/in/eduardo-airaudo/'
}
const ldjson = [
  // Organization — brand/logo eligibility (knowledge panel) + the @id every
  // other node (WebSite, WebApplication, per-page Article) references as publisher.
  {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': ORG_ID,
    name: 'Tenno Ledger',
    alternateName: 'Warframe Market Analytics',
    url: origin,
    logo: {
      '@type': 'ImageObject',
      url: origin + '/android-chrome-384x384.png',
      width: 384,
      height: 384
    },
    founder: AUTHOR,
    sameAs: ['https://github.com/eduair94/warframe', 'https://www.linkedin.com/in/eduardo-airaudo/']
  },
  {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': origin + '/#website',
    name: 'Tenno Ledger',
    alternateName: 'Warframe Market Analytics',
    url: origin,
    inLanguage: locale.value,
    publisher: { '@id': ORG_ID },
    description:
      'Free real-time Warframe Market analytics: live prime prices, set-vs-parts, ducat efficiency, relic and riven valuation, vaulted-price tracking and trading signals.',
    // Sitelinks searchbox — target is the homepage item search (index.vue reads
    // ?q=), so the action resolves to real results (required or Google drops it).
    potentialAction: {
      '@type': 'SearchAction',
      target: { '@type': 'EntryPoint', urlTemplate: origin + '/?q={search_term_string}' },
      'query-input': 'required name=search_term_string'
    }
  },
  {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    '@id': origin + '/#webapp',
    name: 'Tenno Ledger',
    url: origin,
    applicationCategory: 'GameApplication',
    operatingSystem: 'Web',
    browserRequirements: 'Requires JavaScript. Requires HTML5.',
    description:
      'Live Warframe Market trading tools — prime set vs parts, ducat and relic value, riven pricing, flip finder, vaulted-price and volatility tracking.',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    publisher: { '@id': ORG_ID },
    author: AUTHOR,
    sameAs: ['https://github.com/eduair94/warframe']
  }
]
useHead({
  script: ldjson.map((node) => ({
    type: 'application/ld+json',
    innerHTML: JSON.stringify(node).replace(/</g, '\\u003c')
  }))
})

// Global bootstrap: fetch the full item catalogue every page reads from the
// store. This is the single most important SSR fetch — if it returns empty,
// EVERY page renders blank. Hardened after an outage where a slow/cold API made
// this fetch time out, the error was swallowed (data stayed null → empty store),
// and Nitro's SWR then cached that empty render for 60s and served it to everyone:
//   1. retry + a bounded timeout so a transient slow origin doesn't null it out.
//   2. on the server, if the catalogue is still empty, mark the response no-store
//      so the blank render is never SWR-cached (the next request retries).
//   3. on the client (onMounted), if the store is empty after hydration, refetch
//      from the public API so a poisoned/empty SSR payload self-heals — no reload.
// The fetched array is PACKED before it leaves the async-data handler, because
// whatever this returns is what Nuxt serialises into the HTML document. Raw, the
// catalogue is ~1.9 MB of JSON (two thirds of it the same key names repeated
// 3 800 times) and it made every page a 2.3 MB document. Packed it is ~0.65 MB,
// losslessly — see utils/catalogue.ts. Both SSR and the client unpack the same
// bytes, so the hydrated store matches the rendered one exactly.
// It is also SKIPPED entirely on routes that render no market data (the written
// guides, FAQ, creators, tools directory — see routeNeedsCatalogue). Those pages
// were paying the full download-and-revive cost for a store they never read.
const CATALOGUE_FETCH = { retry: 2, retryDelay: 400, timeout: 25000 } as const
const route = useRoute()
const currentNeedsCatalogue = computed(() => routeNeedsCatalogue(route.name, route.params))
// Bootstrap belongs to the initial route. Refreshes follow the current one.
const needsCatalogue = currentNeedsCatalogue.value
const firstRowsOnly = opensWithFirstRows(route.name, route.query)
const wholeInside = shipsWholeCatalogue(route.name, route.query)
// What the server draws the page with. Only the summary of it travels (see shipsWholeCatalogue).
let whole: WarframeItem[] | undefined
const { data } = await useAsyncData('app-items', async (): Promise<PackedCatalogue | null> => {
  if (!needsCatalogue) return null
  const list = await fetchMarketData<WarframeItem[]>(catalogueUrl, CATALOGUE_FETCH).catch(() => null)
  if (!list?.length) return null
  if (wholeInside) return packCatalogue(list)
  if (!firstRowsOnly) whole = list
  return { ...packCatalogue(firstRowsOnly ? openingItems(list) : []), summary: { total: list.length, freshness: catalogueFreshness(list, Date.now()) } }
})
const catalogue = unpackCatalogue(data.value)
const summary = data.value?.summary
if (whole) items.setItems(whole)
if (summary) {
  items.setOpening(catalogue, summary)
} else if (catalogue.length) {
  items.setItems(catalogue)
} else if (import.meta.server && needsCatalogue) {
  const event = useRequestEvent()
  if (event) event.node.res.setHeader('Cache-Control', 'no-store, must-revalidate')
}

// i18n: load the localized item-name dictionary for the active locale during
// SSR so localized names are in the server-rendered HTML (required for search
// indexing). No-op on English; the store rehydrates on the client (Pinia), so
// there's no duplicate client fetch. Page-specific scopes (riven weapons,
// locations, …) are loaded lazily by the pages that render them.
// Skipped on routes that render no item names (see routeNeedsItemNames): there
// the dictionary would be fetched, serialised into the payload and revived for
// nothing.
// Does nothing once they are here, so whoever may still miss some just asks.
const loadItemNames = async () => {
  if (routeNeedsItemNames(route.name)) await translations.ensureScope('items', locale.value)
}
// Such a page brings the names of the rows it opens with: it does not wait for the others.
if (import.meta.server || !summary) await loadItemNames()

// ---- Near-realtime catalogue refresh ---------------------------------------
// The incremental price sync re-prices a few items every few seconds (busy
// markets first), so the catalogue changes continuously: poll every 2 minutes
// and refetch immediately when the tab regains focus — otherwise a kept-open
// tab shows prices as old as its last visit. `cache: 'no-cache'` bypasses the
// browser's HTTP cache and revalidates against the Cloudflare edge (the
// browser otherwise pins the JSON for hours when CF inflates max-age), while
// the edge cache keeps each poll cheap.
const REFRESH_INTERVAL_MS = 120_000
const REFRESH_MIN_GAP_MS = 30_000
// A cached page render can be older than the poll interval (SWR serves the
// stale copy while it re-renders). When the newest price it carries is older
// than this, refresh at mount instead of showing old prices for 2 minutes.
const MOUNT_REFRESH_AFTER_MS = 5 * 60_000
const newestPriceAt = (list: readonly WarframeItem[]): number => {
  let newest = -Infinity
  for (const item of list) {
    const at = Date.parse(String(item?.priceUpdate ?? ''))
    if (at > newest) newest = at
  }
  return newest
}
let refreshTimer: ReturnType<typeof setInterval> | undefined
let lastRefreshAt = catalogue.length ? Date.now() : 0
let refreshing = false
const refreshCatalogue = (force = false, onRequest = false) => {
  if ((!currentNeedsCatalogue.value && !onRequest) || refreshing) return
  if (!force && Date.now() - lastRefreshAt < REFRESH_MIN_GAP_MS) return
  refreshing = true
  // A page just opened starts over as "loading". A try on the page being read does not: the button shows its
  // own wait, and the poll would swap the notice, and move the page, every two minutes of an outage.
  if (force && !onRequest) items.failed = false
  lastRefreshAt = Date.now()
  fetchMarketData<WarframeItem[]>(catalogueUrl, CATALOGUE_FETCH)
    .then((list) => {
      if (list?.length) items.setItems(list)
    })
    .catch(() => {})
    .finally(() => {
      refreshing = items.requested = false
      items.failed = !items.allItems.length
    })
}
// A dialog on a catalogue-free page asked for live prices. Pages that carry the
// catalogue already keep it fresh, so the request costs them nothing.
watch(
  () => items.requested,
  (requested) => {
    if (!requested) return
    const empty = !items.allItems.length
    if (empty || !currentNeedsCatalogue.value) refreshCatalogue(empty, true)
    if (!refreshing) items.requested = false
  }
)
const onVisibilityChange = () => {
  if (!document.hidden) refreshCatalogue()
}

// Polling pauses on guides, FAQ, etc. Catch up on return to the market,
// including back/forward navigation. An empty store bypasses the cooldown
// so an earlier failed request cannot leave the next market page blank.
watch(
  // Two sources, not one array: a filter written in the address is not a move.
  [() => route.name, currentNeedsCatalogue],
  ([name, needed], [, neededBefore]) => {
    loadItemNames()
    if (!needed) return
    if (!items.allItems.length) refreshCatalogue(true)
    else if (!neededBefore) refreshCatalogue()
  }
)

// Client-side locale switch: the app root's setup runs once, so a later switch
// to /de, /fr, … won't re-trigger the SSR dictionary load above. Fetch the new
// locale's item dictionary on change; names update reactively once it lands.
watch(locale, (l, prev) => {
  if (routeNeedsItemNames(route.name)) translations.ensureScope('items', l)
  // The single hook that sees BOTH switch paths (LanguageMenu and the
  // browser-language suggestion banner), so locale adoption is measured once.
  if (prev && prev !== l) trackLocaleChange(prev, l)
})

// The <LoadingBar/> overlay renders visible by default (the initial-load
// spinner). Guarantee it hides once the app has mounted so it can never stick,
// independent of any individual page's own hide logic. Client navigation is
// handled by plugins/nav-loading.client.ts.
onMounted(() => {
  const el = document.getElementById('spinner-wrapper')
  if (el) el.style.display = 'none'
  if (items.opening) {
    // The rest of the market, and of its names, once the page answers.
    onNuxtReady(() => {
      loadItemNames()
      if (!items.allItems.length) refreshCatalogue(true)
    })
  } else if (needsCatalogue && !items.allItems.length) {
    // Self-heal (see bootstrap note #3): if SSR delivered an empty catalogue (slow/
    // cold API, or an SWR-cached blank render), the store is empty and every page
    // would render blank. Refetch client-side from the public API so the UI recovers
    // without a manual reload. Cheap: the public API is Cloudflare-cached.
    //
    // Today this outage is silent — the page just looks empty. Report it so the
    // blank-render rate is visible instead of only showing up as bounces.
    trackAction('catalogue_empty')
    refreshCatalogue(true)
  } else if (needsCatalogue && Date.now() - newestPriceAt(items.allItems) > MOUNT_REFRESH_AFTER_MS) {
    refreshCatalogue(true)
  }
  refreshTimer = setInterval(() => {
    if (document.hidden) return
    loadItemNames()
    refreshCatalogue()
  }, REFRESH_INTERVAL_MS)
  document.addEventListener('visibilitychange', onVisibilityChange)
})

onBeforeUnmount(() => {
  if (refreshTimer) clearInterval(refreshTimer)
  document.removeEventListener('visibilitychange', onVisibilityChange)
})
</script>

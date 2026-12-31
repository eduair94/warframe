/**
 * Global GA4 instrumentation that must not be duplicated per page:
 *
 *  1. `page_view` on the first render AND on every SPA route change. This is
 *     the important one: nuxt-gtag v3 has no router integration and the tag's
 *     own automatic page_view only fires on the hard page load, so before this
 *     plugin every client-side navigation on the site was invisible to GA4 —
 *     a 30+ page SPA was being reported as a handful of landing pages. The GA4
 *     tag is configured with `send_page_view: false` (nuxt.config.ts) so this
 *     is the single source of page views.
 *  2. `outbound_click` via one delegated listener, instead of touching the ~60
 *     anchors that leave for warframe.market / the wiki / drop tables / tools.
 *  3. `scroll_depth` (25/50/75/90), reset per route — the engagement signal GA4
 *     "enhanced measurement" would give us if it worked on SPA views.
 *  4. `exception` from Vue errors and unhandled rejections.
 *  5. `web_vitals` (LCP / CLS / INP) — real field performance per page.
 *  6. Sticky user properties (locale, display mode, PWA) so every report can be
 *     segmented by them.
 *
 * All of it is client-only, listener-passive and wrapped so that no analytics
 * failure can ever break navigation or a click.
 */
import { toolFromPath, trackEvent, setUserProperties, flushPendingEvents } from '~/composables/useAnalytics'
import { isLocalCopy } from '~/utils/local-copy'
import { hasPrivateQuery } from '~/utils/clarity-policy'

/** Outbound hosts we care enough about to label instead of lumping as "other". */
const DOMAIN_LABELS: Array<[RegExp, string]> = [
  [/(^|\.)warframe\.market$/i, 'warframe_market'],
  [/(^|\.)warframe\.fandom\.com$/i, 'wiki'],
  [/(^|\.)wiki\.warframe\.com$/i, 'wiki'],
  [/(^|\.)warframestat\.us$/i, 'drop_tables'],
  [/(^|\.)(youtube|youtube-nocookie|youtu)\.(com|be)$/i, 'youtube'],
  [/(^|\.)github\.com$/i, 'github'],
  [/(^|\.)reddit\.com$/i, 'reddit'],
  [/(^|\.)linkedin\.com$/i, 'social'],
  [/(^|\.)(twitter|x)\.com$/i, 'social'],
  [/(^|\.)discord\.(gg|com)$/i, 'social']
]

function labelFor(host: string): string {
  for (const [pattern, label] of DOMAIN_LABELS) if (pattern.test(host)) return label
  return 'external_tool'
}

export default defineNuxtPlugin((nuxtApp) => {
  if (!import.meta.client) return
  // Builds tried on a developer's machine sent 110 sessions to the live property on
  // 2026-12-29 and 30, more than organic search did. Without the tag nothing leaves.
  // The tag also reads document.referrer on automatic events. It stays fixed for this document.
  if (isLocalCopy(window.location.hostname) || hasPrivateQuery(document.referrer)) return

  const router = useRouter()
  const { initialize } = useGtag()

  // ---- 0. lazy gtag.js boot -------------------------------------------------
  // The tag is configured `initMode: 'manual'` so nothing third-party runs while
  // the app hydrates: gtag.js is ~160 KB to fetch, parse and execute, and it was
  // the single largest item in Total Blocking Time — a cost paid on the main
  // thread, during the exact window in which the page is supposed to become
  // usable, for a script the visitor gains nothing from.
  //
  // It boots on the FIRST real interaction — a tap, a key, a scroll — which is
  // both the moment the visitor has actually engaged and the moment the main
  // thread is provably free. A long timer is the backstop for genuinely passive
  // sessions (a page left open, read without scrolling).
  //
  // Nothing is lost by waiting: useAnalytics buffers every event (including the
  // initial page_view) and flushPendingEvents replays the queue into dataLayer
  // as soon as the tag is up.
  const PASSIVE_BOOT_DELAY = 10_000
  const INTERACTION_EVENTS = ['pointerdown', 'keydown', 'touchstart', 'scroll'] as const
  let gtagBooted = false
  let waitingForCleanup = false
  let privateHistory = false
  // A running tag observes pushState itself. Open a new sign-in in a fresh document.
  router.beforeEach((to) => {
    if (!gtagBooted && !(window as Window & { clarity?: unknown }).clarity) return
    if (!hasPrivateQuery(to.fullPath)) return
    const { origin, pathname, search } = window.location
    const target = new URL(to.fullPath, origin)
    if (target.origin !== origin) return false
    // A fragment alone would keep the running tags. Change the path without
    // moving a fragment credential into a request to the server.
    if (target.hash && target.pathname === pathname && target.search === search) {
      if (pathname === '/') target.search += '&'
      else target.pathname = pathname.endsWith('/') ? pathname.slice(0, -1) : pathname + '/'
    }
    window.location.assign(target.href)
    return false
  })
  const bootGtag = () => {
    if (gtagBooted || privateHistory) return
    waitingForCleanup = hasPrivateQuery(window.location.href) || hasPrivateQuery(router.currentRoute.value.fullPath)
    if (waitingForCleanup) return
    try {
      // initialize() calls useHead internally, so timer/DOM callbacks must
      // restore the Nuxt context too, not only capture the composable early.
      nuxtApp.runWithContext(() => initialize())
      flushPendingEvents()
      gtagBooted = true
      stopWaiting()
      for (const type of INTERACTION_EVENTS) window.removeEventListener(type, bootGtag, true)
    } catch {
      // A blocked or failed tag must never surface to the user.
    }
  }
  const stopWaiting = router.afterEach((to, from, failure) => {
    if (failure) return
    // Leaving before the account page replaces its URL can leave the code on Back.
    // Once started, the tag observes history changes without going through this plugin.
    const back = router.options.history.state?.back
    const privateBack = typeof back === 'string' && hasPrivateQuery(back)
    if (privateBack || (from.path !== to.path && hasPrivateQuery(from.fullPath))) {
      privateHistory = true
      stopWaiting()
    } else if (waitingForCleanup) {
      bootGtag()
    }
  })
  for (const type of INTERACTION_EVENTS) {
    window.addEventListener(type, bootGtag, { passive: true, capture: true })
  }
  nuxtApp.hook('app:mounted', () => {
    setTimeout(bootGtag, PASSIVE_BOOT_DELAY)
  })

  const config = useRuntimeConfig().public.gtag as { tags?: Array<{ id?: string } | string> }
  // page_view is routed to the GA4 property only: the Google Ads tag fires its
  // own on load and does not need one hit per SPA navigation.
  const rawTags = (config?.tags ?? []) as Array<{ id?: string } | string>
  const gaId = rawTags
    .map((t) => (typeof t === 'string' ? t : t?.id))
    .find((id): id is string => !!id && id.startsWith('G-'))

  // ---- 1. page_view ---------------------------------------------------------
  let lastPath = ''
  const sendPageView = (path: string) => {
    if (path === lastPath) return // guard against replace()/query-only churn double-firing
    lastPath = path
    trackEvent('page_view', {
      page_path: path,
      // A page view can enter the buffer before sign-in finishes.
      page_location: hasPrivateQuery(window.location.href) ? window.location.origin + path : window.location.href,
      page_title: document.title,
      page_referrer: document.referrer || undefined,
      tool: toolFromPath(path),
      locale: String((nuxtApp as any).$i18n?.locale?.value ?? ''),
      send_to: gaId
    })
  }

  // ---- 3. scroll depth ------------------------------------------------------
  const THRESHOLDS = [25, 50, 75, 90]
  let fired = new Set<number>()
  let scrollQueued = false
  const onScroll = () => {
    if (scrollQueued) return
    scrollQueued = true
    requestAnimationFrame(() => {
      scrollQueued = false
      const doc = document.documentElement
      const scrollable = doc.scrollHeight - window.innerHeight
      if (scrollable < 400) return // short pages: a "90% scroll" there means nothing
      const pct = ((window.scrollY + window.innerHeight) / doc.scrollHeight) * 100
      for (const t of THRESHOLDS) {
        if (pct >= t && !fired.has(t)) {
          fired.add(t)
          trackEvent('scroll_depth', {
            percent_scrolled: t,
            page_path: router.currentRoute.value.path,
            tool: toolFromPath(router.currentRoute.value.path)
          })
        }
      }
    })
  }

  // Fires after the page component is mounted, so document.title is the new
  // page's (useHead has flushed) rather than the previous route's.
  nuxtApp.hook('page:finish', () => {
    const path = router.currentRoute.value.path
    fired = new Set()
    // One frame of slack for title/meta updates that land after page:finish.
    requestAnimationFrame(() => sendPageView(path))
  })

  // ---- 2. outbound clicks ---------------------------------------------------
  const onClick = (e: MouseEvent) => {
    try {
      const anchor = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      if (!anchor) return
      // Links in an AI answer are the model's text: they never go to analytics.
      if (anchor.closest('[data-testid="assistant"]')) return
      const href = anchor.getAttribute('href') || ''
      if (!/^https?:/i.test(href)) return
      const url = new URL(href, window.location.href)
      if (url.host === window.location.host) return
      const text = (anchor.textContent || anchor.getAttribute('aria-label') || '').trim()
      if (hasPrivateQuery(url.href) || hasPrivateQuery(text)) return
      const path = router.currentRoute.value.path
      trackEvent('outbound_click', {
        link_url: url.href,
        link_domain: url.host,
        link_target: labelFor(url.host),
        link_text: text.slice(0, 80),
        page_path: path,
        tool: toolFromPath(path)
      })
    } catch {
      // Never let tracking swallow or break a real navigation.
    }
  }

  // ---- 4. errors ------------------------------------------------------------
  const trackException = (description: string, fatal = false) =>
    trackEvent('exception', {
      description: hasPrivateQuery(description) ? 'Private URL' : description.slice(0, 100),
      fatal,
      page_path: router.currentRoute.value.path
    })

  nuxtApp.hook('vue:error', (err: any) => trackException(`vue: ${err?.message ?? err}`))
  nuxtApp.hook('app:error', (err: any) => trackException(`app: ${err?.message ?? err}`, true))
  const onRejection = (e: PromiseRejectionEvent) =>
    trackException(`unhandled: ${e.reason?.message ?? e.reason}`)

  // ---- 6. user properties ---------------------------------------------------
  const standalone =
    window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true
  setUserProperties({
    app_locale: String((nuxtApp as any).$i18n?.locale?.value ?? 'en'),
    display_mode: standalone ? 'standalone' : 'browser',
    // Coarse device class — GA4's own device dimension is UA-based and does not
    // know about the mobile-card vs desktop-table split this app renders.
    viewport_class: window.innerWidth < 600 ? 'mobile' : window.innerWidth < 1280 ? 'tablet' : 'desktop'
  })

  // ---- 5. web vitals --------------------------------------------------------
  // Defer Google's implementation until hydration finishes. It reads buffered
  // entries and handles CLS session windows, INP interactions and bfcache.
  // Document metrics belong to the landing URL, even after an SPA navigation.
  const landingPath = router.currentRoute.value.path
  nuxtApp.hook('app:mounted', async () => {
    try {
      const { onCLS, onINP, onLCP } = await import('web-vitals')
      const report = (metric: import('web-vitals').Metric) => {
        const path = metric.navigationURL
          ? new URL(metric.navigationURL, window.location.origin).pathname
          : landingPath
        trackEvent('web_vitals', {
          metric_name: metric.name,
          metric_value: metric.value,
          metric_delta: metric.delta,
          metric_id: metric.id,
          metric_rating: metric.rating.replace('-', '_'),
          navigation_type: metric.navigationType,
          page_path: path,
          tool: toolFromPath(path),
          send_to: gaId
        })
      }
      onCLS(report)
      onINP(report)
      onLCP(report)
    } catch {
      // A blocked chunk or unsupported browser must never break the page.
    }
  })

  document.addEventListener('click', onClick, { capture: true, passive: true })
  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('unhandledrejection', onRejection)

  // First view: `page:finish` does not fire for the SSR-hydrated initial route.
  nuxtApp.hook('app:mounted', () => {
    requestAnimationFrame(() => sendPageView(router.currentRoute.value.path))
  })
})

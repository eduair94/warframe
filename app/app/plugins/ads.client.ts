/**
 * Google AdSense. Inert until ADS_LIVE_SINCE is set (ecosystem.config.js, docs/ads.md).
 *
 * Like gtag and Clarity the script waits for the first real interaction: it never competes with
 * hydration, and visits that do nothing (bots, prerenders) cause no ad request, which protects
 * the AdSense account from invalid traffic. In Europe the script itself asks for consent with
 * the message configured in AdSense.
 */
import { ADSENSE_CLIENT, adsAllowedOn } from '~/utils/ads'
import { isAutomatedBrowser } from '~/utils/error-report'

export default defineNuxtPlugin((nuxtApp) => {
  const { viewer, adsLive, salesOpen, followSession } = useAdFree()
  if (!adsLive && !salesOpen) return
  nuxtApp.hook('app:mounted', () => nuxtApp.runWithContext(followSession))
  if (!adsLive || isAutomatedBrowser(navigator)) return

  const router = useRouter()
  const EVENTS = ['pointerdown', 'keydown', 'touchstart', 'scroll'] as const
  let interacted = false
  let loaded = false

  const load = () => {
    if (loaded || !interacted || viewer.value !== 'ads') return
    if (!adsAllowedOn(router.currentRoute.value.path)) return
    loaded = true
    const host = window as unknown as { adsbygoogle?: unknown[] & { requestNonPersonalizedAds?: number } }
    host.adsbygoogle = host.adsbygoogle || []
    if ((navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl) {
      host.adsbygoogle.requestNonPersonalizedAds = 1
    }
    const script = document.createElement('script')
    script.async = true
    script.crossOrigin = 'anonymous'
    script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`
    document.head.appendChild(script)
  }
  const onInteraction = (event: Event) => {
    if (!event.isTrusted) return
    for (const type of EVENTS) window.removeEventListener(type, onInteraction, true)
    interacted = true
    load()
  }
  for (const type of EVENTS) window.addEventListener(type, onInteraction, { passive: true, capture: true })
  watch(viewer, load)
  router.afterEach(() => { void nextTick(load) })
})

/**
 * Who sees ads, and the account's paid period without them. The API decides; the browser keeps
 * its last answer (utils/ads.ts, AdFreeHint) so a paying visitor's next page starts without ads.
 */
import {
  AD_FREE_HINT_KEY, adsAreLive, hintIsFree, hintIsFresh, openPayMethods, parseHint,
  type AdFreeHint, type AdFreeSummary, type AdViewer
} from '~/utils/ads'

function readHint(): AdFreeHint | null {
  try {
    return parseHint(window.localStorage.getItem(AD_FREE_HINT_KEY))
  } catch {
    return null
  }
}

function writeHint(hint: AdFreeHint | null) {
  try {
    if (hint) window.localStorage.setItem(AD_FREE_HINT_KEY, JSON.stringify(hint))
    else window.localStorage.removeItem(AD_FREE_HINT_KEY)
  } catch { /* private mode: asked again on the next page */ }
}

export function useAdFree() {
  const { adsLiveSince, adFreeSales } = useRuntimeConfig().public
  const payMethods = openPayMethods(adFreeSales)
  const auth = useAuthStore()
  const api = useUserApi()
  const viewer = useState<AdViewer>('ad-viewer', () => 'unknown')
  const summary = useState<AdFreeSummary | null>('ad-free-summary', () => null)

  function accept(uid: string, next: AdFreeSummary) {
    // Signed out or changed account while the answer was on its way.
    if (auth.profile?.uid !== uid) return
    summary.value = next
    viewer.value = next.active ? 'free' : 'ads'
    writeHint({ uid, active: next.active, until: next.until, checkedAt: Date.now() })
  }

  async function refresh() {
    const uid = auth.profile?.uid
    if (!uid) return
    const next = await api.adFree()
    if (next) accept(uid, next)
    // Without an answer a known payer keeps the period we last saw.
    else if (auth.profile?.uid === uid) {
      const hint = readHint()
      viewer.value = hint?.uid === uid && hintIsFree(hint) ? 'free' : 'ads'
    }
  }

  /** Follows the session for as long as the app lives. Called once, by plugins/ads.client.ts. */
  function followSession() {
    if (document.documentElement.classList.contains('ad-free')) viewer.value = 'free'
    watch(viewer, (now) => document.documentElement.classList.toggle('ad-free', now === 'free'))
    watch(() => [auth.ready, auth.profile?.uid] as const, ([ready, uid]) => {
      if (!ready) return
      if (!uid) {
        summary.value = null
        viewer.value = 'ads'
        writeHint(null)
        return
      }
      const hint = readHint()
      if (hintIsFresh(hint, uid)) viewer.value = hintIsFree(hint) ? 'free' : 'ads'
      else void refresh()
    }, { immediate: true })
  }

  return {
    viewer,
    summary,
    adsLive: adsAreLive(adsLiveSince),
    payMethods,
    /** Payments work on this server. */
    salesOpen: payMethods.length > 0,
    accept,
    refresh,
    followSession
  }
}

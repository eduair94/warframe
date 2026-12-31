/**
 * Microsoft Clarity: heatmaps, recordings, rage and dead clicks. Inert unless
 * NUXT_PUBLIC_CLARITY_ID is set, which only ecosystem.config.js (production) does.
 *
 * Like gtag it waits for the first interaction, so it never competes with
 * hydration and passive bots are not recorded. utils/clarity-policy.ts decides
 * who is left out. Account data is masked in the markup (`data-clarity-mask`).
 */
import { mayRecord } from '~/utils/clarity-policy'
import { isAutomatedBrowser } from '~/utils/error-report'

type ClarityQueue = ((...args: unknown[]) => void) & { q?: unknown[] }

export default defineNuxtPlugin((nuxtApp) => {
  const projectId = String(useRuntimeConfig().public.clarityId || '')
  if (!projectId) return

  const allowed = () => mayRecord({
    projectId,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    globalPrivacyControl: (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl,
    automated: isAutomatedBrowser(navigator),
    path: window.location.pathname,
    search: window.location.search + window.location.hash,
    referrer: document.referrer
  })
  // A sign-in link keeps this whole page load out: its URL would travel as the referrer.
  if (!allowed()) return

  const EVENTS = ['pointerdown', 'keydown', 'touchstart', 'scroll'] as const
  const start = () => {
    if (!allowed()) return // navigated to /account meanwhile: try on the next interaction
    for (const type of EVENTS) window.removeEventListener(type, start, true)
    const host = window as unknown as { clarity?: ClarityQueue }
    if (host.clarity) return
    const clarity: ClarityQueue = (...args) => { (clarity.q = clarity.q || []).push(args) }
    host.clarity = clarity
    // Queued before the script exists. Clarity still sets its own and Microsoft's cookies
    // (_clck, MUID through c.clarity.ms): /privacy says so.
    clarity('consentv2', { ad_Storage: 'denied', analytics_Storage: 'granted' })
    clarity('set', 'locale', String((nuxtApp.$i18n as { locale?: { value?: string } } | undefined)?.locale?.value ?? 'en'))
    const script = document.createElement('script')
    script.async = true
    script.src = `https://www.clarity.ms/tag/${projectId}`
    document.head.appendChild(script)
  }
  for (const type of EVENTS) window.addEventListener(type, start, { passive: true, capture: true })
})

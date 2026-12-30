/**
 * Advertising rules: where units go, who sees them and when Google's script loads. Pure and
 * import-free, so `node --test` loads it. How to turn ads on: docs/ads.md.
 */

export const ADSENSE_CLIENT = 'ca-pub-7038674901615097'

export type AdPlacement = 'content-end' | 'in-article'

/** Ad unit ids from AdSense. A placement without one renders nothing. */
export const AD_UNITS: Record<AdPlacement, string> = {
  'content-end': '7857797221',
  'in-article': '7689442118'
}

/** Amounts offered in USD: the same list the API accepts (services/adFreeRules.ts). */
export const AD_FREE_AMOUNTS = [5, 10, 20] as const
export const AD_FREE_MONTHS = 12
/** Days to change one's mind and get the whole payment back: /terms promises it. */
export const REFUND_DAYS = 14

/** How to pay, in the order the page offers it. The same names as in services/adFreeRules.ts. */
export const PAY_METHODS = ['paypal', 'crypto'] as const
export type PayMethod = (typeof PAY_METHODS)[number]

/** The methods this server has keys for, from the list in ecosystem.config.js. */
export const openPayMethods = (list: unknown): PayMethod[] =>
  PAY_METHODS.filter((method) => String(list || '').split(',').includes(method))

/** `unknown` until the browser has read the session; then who the visitor is. */
export type AdViewer = 'unknown' | 'ads' | 'free'

export interface AdFreeSummary {
  active: boolean
  until: string | null
  waitingMonths: number
  payments: { amount: number; currency: string; status: string; approvedAt: string | null }[]
}

/** Starting a payment: where to pay, or the state of an earlier payment that is enough. */
export interface AdFreeCheckout {
  url?: string
  paid?: 'approved' | 'pending'
}

/** The site shows ads from the day in ecosystem.config.js on; no day, no ads. */
export function adsAreLive(since: string | undefined, now = Date.now()): boolean {
  const start = Date.parse(since || '')
  return Number.isFinite(start) && start <= now
}

/** Pages about the person or the payment carry no ads. */
export function adsAllowedOn(path: string): boolean {
  return !/^(?:\/[a-z]{2}(?:-[a-z]+)?)?\/(?:account|ad-free|privacy|terms)\/?$/i.test(path)
}

/** Two units at most in a guide, between sections, never after the last one. */
export function adAfterSection(index: number, total: number): boolean {
  return (index === 1 || index === 6) && index < total - 1
}

/** What the last answer about an account said, so its next page starts right without a request. */
export interface AdFreeHint {
  uid: string
  active: boolean
  /** Null while a paid period waits for the first ads. */
  until: string | null
  checkedAt: number
}

export const AD_FREE_HINT_KEY = 'wf_ad_free'
const RECHECK_MS = 6 * 3_600_000

export function parseHint(raw: string | null): AdFreeHint | null {
  try {
    const hint = JSON.parse(raw || 'null')
    if (typeof hint?.uid !== 'string' || typeof hint.checkedAt !== 'number') return null
    return { uid: hint.uid, active: hint.active === true, checkedAt: hint.checkedAt, until: typeof hint.until === 'string' ? hint.until : null }
  } catch {
    return null
  }
}

export function hintIsFree(hint: AdFreeHint | null, now = Date.now()): boolean {
  return !!hint?.active && (!hint.until || Date.parse(hint.until) > now)
}

export function hintIsFresh(hint: AdFreeHint | null, uid: string, now = Date.now()): boolean {
  return hint?.uid === uid && hint.checkedAt <= now && now - hint.checkedAt < RECHECK_MS
}

/**
 * Runs in <head> before the first paint: a paying visitor never sees the reserved boxes that the
 * cached HTML, the same for everybody, contains. The app takes the class over once it starts.
 */
export const AD_FREE_PAINT_SCRIPT = `try{var h=JSON.parse(localStorage.getItem('${AD_FREE_HINT_KEY}'));if(h&&h.active===true&&(!h.until||Date.parse(h.until)>Date.now())&&localStorage.getItem('wf_auth_hint')==='1')document.documentElement.classList.add('ad-free')}catch(e){}`

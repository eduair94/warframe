/**
 * Authenticated calls to the account API (`/me*`).
 *
 * Every request carries a fresh Firebase ID token in `Authorization: Bearer`.
 * The API verifies it itself (services/firebaseToken.ts) and answers with
 * `Cache-Control: private, no-store`, so none of this ever touches the shared
 * response cache.
 *
 * All methods but `call` resolve to `null` rather than throwing: sync is best-effort
 * background work behind a local-first UI, and a failed sync must never break
 * the page the user is looking at. Callers surface state via `useUserData()`'s
 * `syncState` instead.
 */
import type { UserData, UserSection } from '../utils/userStorage'
import type { AdFreeCheckout, AdFreeSummary } from '../utils/ads'

export interface AccountUser {
  uid: string
  email: string | null
  displayName?: string | null
  photoURL?: string | null
  locale?: string
  provider?: string | null
  createdAt: string
  lastSeen: string
  data: UserData
}

/** The sign-in check and the limit of the server answer with a text, without a code. */
const CODE_OF_STATUS: Record<number, string> = { 401: 'unauthorized', 429: 'rate_limited', 503: 'unavailable' }

/** Why the account API refused, as the code it answered (`services/publicApi/params.ts`), or `network`. */
export class AccountError extends Error {
  constructor(readonly code: string) {
    super(code)
  }
}

export interface SyncAnswer {
  updatedAt: string
  /** Alerts that one of the person's programs changed after `base`: the server kept these instead of ours. */
  kept?: UserData['watchlist']
}

export function useUserApi() {
  const base = useApiBase()
  const auth = useAuthStore()

  /**
   * For something the person asked for and waits on: throws an `AccountError` with
   * the code of the server. Never repeated by itself: a second try could make a second key.
   */
  async function call<T>(path: string, options: Record<string, any> = {}): Promise<T> {
    const token = await auth.getIdToken()
    if (!token) throw new AccountError('unauthorized')
    try {
      return await $fetch<any>(`${base}${path}`, {
        ...options,
        headers: { ...(options.headers || {}), Authorization: `Bearer ${token}` },
        // Sync is chatty and non-critical; fail fast instead of hanging the UI.
        timeout: options.timeout ?? 20000,
        retry: options.retry ?? 0,
      })
    } catch (e: any) {
      throw new AccountError(e?.data?.error?.code || CODE_OF_STATUS[e?.status as number] || 'network')
    }
  }

  /** Background work: `null` instead of an error, after one more try. */
  const authed = <T>(path: string, options: Record<string, any> = {}): Promise<T | null> =>
    call<T>(path, { retry: 1, ...options }).catch(() => null)

  /** Whether the API has accounts switched on (public, cacheable). */
  async function config(): Promise<{ enabled: boolean; projectId: string } | null> {
    try {
      return await $fetch<{ enabled: boolean; projectId: string }>(`${base}/auth/config`, {
        timeout: 10000,
      })
    } catch {
      return null
    }
  }

  /** Full account payload; creates the record on first call. */
  async function me(locale?: string): Promise<AccountUser | null> {
    const query = locale ? `?locale=${encodeURIComponent(locale)}` : ''
    const res = await authed<{ ok: boolean; user: AccountUser }>(`/me${query}`)
    return res?.user ?? null
  }

  /** Replace one section server-side. */
  async function sync(section: UserSection, value: unknown, base?: string): Promise<SyncAnswer | null> {
    const res = await authed<SyncAnswer & { ok?: boolean }>('/me/sync', {
      method: 'POST',
      body: { section, value, base },
    })
    return res?.ok ? res : null
  }

  /** Union the local snapshot with the stored copy (first sign-in). */
  async function merge(data: UserData, locale?: string): Promise<AccountUser | null> {
    const res = await authed<{ ok: boolean; user: AccountUser }>('/me/merge', {
      method: 'POST',
      body: { data, locale },
    })
    return res?.user ?? null
  }

  async function profile(patch: {
    displayName?: string
    locale?: string
  }): Promise<AccountUser | null> {
    const res = await authed<{ ok: boolean; user: AccountUser }>('/me/profile', {
      method: 'POST',
      body: patch,
    })
    return res?.user ?? null
  }

  /** Deletes everything the server holds for this account. */
  async function destroy(): Promise<boolean> {
    const res = await authed<{ ok?: boolean }>('/me/delete', { method: 'POST', body: {} })
    return !!res?.ok
  }

  /** The account's paid period without ads. */
  async function adFree(): Promise<AdFreeSummary | null> {
    const res = await authed<AdFreeSummary & { error?: string }>('/me/ad-free')
    return res && !res.error ? res : null
  }

  /** Starts a payment: where to pay, or the state of an earlier payment. Not retried. */
  async function adFreeCheckout(amount: number, provider: PayMethod, locale: string): Promise<AdFreeCheckout | null> {
    const res = await authed<AdFreeCheckout>('/me/ad-free/checkout', {
      method: 'POST',
      body: { amount, provider, locale },
      retry: 0,
      timeout: 45000,
    })
    return res?.url || res?.paid ? res : null
  }

  /** Back from paying: the API asks the provider and says what happened with that order. */
  async function adFreeConfirm(orderId: string, paymentId?: string) {
    const res = await authed<{ result?: string; amount: number | null; summary: AdFreeSummary }>('/me/ad-free/confirm', {
      method: 'POST',
      body: { orderId, paymentId },
      timeout: 45000,
    })
    return res?.result ? { result: res.result, amount: res.amount, summary: res.summary } : null
  }

  return { call, config, me, sync, merge, profile, destroy, adFree, adFreeCheckout, adFreeConfirm }
}

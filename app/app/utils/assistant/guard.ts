import { ChatFailure } from './failure'

/**
 * Every call in a turn ends: it answers, it runs out of time or it gets stopped.
 *
 * `fetch` has no limit and Puter waits fifteen minutes without a byte. A phone losing its connection
 * in the background left the chat waiting on a dead socket. No Vue or DOM here, except the
 * `PageLife` passed in from outside, so the clock can be tested.
 */

/** Runs a call with its time limit. */
export type CallGuard = <T>(run: (signal: AbortSignal) => Promise<T>) => Promise<T>

export const unguarded: CallGuard = run => run(new AbortController().signal)

/** A thinking model with a long search to read takes more than a minute. */
export const MODEL_TIMEOUT_MS = 90_000
export const TOOL_TIMEOUT_MS = 45_000
export const CONNECT_TIMEOUT_MS = 25_000
/** The sign-in window waits for a person. */
export const SIGN_IN_TIMEOUT_MS = 4 * 60_000

/** Back from the background, an old request has this long to show it's alive. */
const RESUME_GRACE_MS = 15_000
/** A request just sent keeps the normal wait. */
const RESUME_MIN_AGE_MS = 40_000

/** Whether the page is visible, and a notice when it or the network comes back. */
export interface PageLife {
  hidden: () => boolean
  /** Returns the function that stops listening. */
  onReturn: (callback: () => void) => () => void
}

export function browserPageLife(): PageLife {
  return {
    hidden: () => document.visibilityState === 'hidden',
    onReturn(callback) {
      const visible = () => {
        if (document.visibilityState === 'visible') callback()
      }
      document.addEventListener('visibilitychange', visible)
      window.addEventListener('pageshow', visible)
      window.addEventListener('online', visible)
      return () => {
        document.removeEventListener('visibilitychange', visible)
        window.removeEventListener('pageshow', visible)
        window.removeEventListener('online', visible)
      }
    },
  }
}

/** The connection failed, not the server. `fetch` throws a TypeError and Puter gives the XMLHttpRequest at 0. */
export function isConnectionError(error: unknown): boolean {
  if (error instanceof TypeError) return true
  if (!error || typeof error !== 'object') return false
  const { code, status, readyState } = error as Record<string, unknown>
  return code === 'network_error' || code === 'request_timeout' || (status === 0 && readyState === 4)
}

export interface GuardOptions {
  timeoutMs: number
  /** The turn's signal. */
  signal?: AbortSignal | undefined
  page?: PageLife | undefined
  now?: () => number
}

type Attempt<T> = { ok: true, value: T } | { ok: false, error: unknown, interrupted: boolean }

const reasonOf = (signal?: AbortSignal) => signal?.reason instanceof ChatFailure ? signal.reason : new ChatFailure('stopped')

function attempt<T>(run: (signal: AbortSignal) => Promise<T>, { timeoutMs, signal, page, now = Date.now }: GuardOptions): Promise<Attempt<T>> {
  return new Promise((resolve) => {
    const controller = new AbortController()
    const startedAt = now()
    let deadline = startedAt + timeoutMs
    let interrupted = page?.hidden() ?? false
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined

    const finish = (result: Attempt<T>) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      stopListening?.()
      signal?.removeEventListener('abort', onStop)
      resolve(result)
      // After the verdict: the cancel error must not beat the reason we give.
      if (!result.ok) controller.abort(result.error)
    }
    const onStop = () => finish({ ok: false, error: reasonOf(signal), interrupted: false })
    // The clock is checked on each wake-up: a phone freezes timers in the background.
    const arm = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (now() < deadline) return arm()
        finish({ ok: false, error: new ChatFailure('timeout'), interrupted: interrupted || (page?.hidden() ?? false) })
      }, Math.max(0, deadline - now()))
    }

    const stopListening = page?.onReturn(() => {
      interrupted = true
      deadline = Math.min(deadline, Math.max(now() + RESUME_GRACE_MS, startedAt + RESUME_MIN_AGE_MS))
      arm()
    })
    if (signal?.aborted) return onStop()
    signal?.addEventListener('abort', onStop)
    arm()
    // The `async` function turns a `throw` into a rejection without delaying the call: the sign-in
    // window opens inside the click.
    ;(async () => run(controller.signal))().then(
      value => finish({ ok: true, value }),
      (error) => {
        const lost = isConnectionError(error)
        finish({
          ok: false,
          error: lost ? new ChatFailure('connection', '', { cause: error }) : error,
          interrupted: lost && (interrupted || (page?.hidden() ?? false)),
        })
      },
    )
  })
}

function untilVisible(page: PageLife, signal?: AbortSignal): Promise<void> {
  if (!page.hidden()) return Promise.resolve()
  return new Promise((resolve, reject) => {
    const stop = page.onReturn(() => {
      stop()
      signal?.removeEventListener('abort', aborted)
      resolve()
    })
    const aborted = () => {
      stop()
      reject(reasonOf(signal))
    }
    signal?.addEventListener('abort', aborted, { once: true })
  })
}

/**
 * Runs a call with a limit. One lost because the phone cut off in the background is repeated once
 * on return: everything here only reads, and the turn keeps the searches already done. The rest is reported.
 */
export async function guardCall<T>(run: (signal: AbortSignal) => Promise<T>, options: GuardOptions): Promise<T> {
  const first = await attempt(run, options)
  if (first.ok) return first.value
  if (!first.interrupted || !options.page) throw first.error
  await untilVisible(options.page, options.signal)
  const second = await attempt(run, options)
  if (second.ok) return second.value
  throw second.error
}

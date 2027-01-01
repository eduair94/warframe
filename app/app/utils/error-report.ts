/**
 * What may be reported to Sentry and in which shape. Pure and import-free, so
 * the browser plugin, the Nitro plugin and `node --test` share the same rules.
 */

/** Errors that say nothing about this site's code. */
const NOISE: RegExp[] = [
  /ResizeObserver loop/i,
  /^Script error\.?$/i,
  // The visitor's connection, an ad blocker or a closed tab.
  /Failed to fetch(?! dynamically)|NetworkError when attempting|^Load failed|network connection was lost|<no response>/i,
  /AbortError|The operation was aborted|signal is aborted/i,
  // Injected by in-app browsers and extensions.
  /webkit\.messageHandlers|__firefox__|instantSearchSDK|Extension context invalidated/i,
  // The link scanner of Outlook, which opens the page in its own browser.
  /^Object Not Found Matching Id:\d+, MethodName:\w+, ParamCount:\d+$/
]
const EXTENSION_FRAME = /(?:chrome|moz|safari-web|safari)-extension:\/\//i
const BOT = /bot\b|crawl|spider|slurp|headless|lighthouse|pagespeed|yandex\.com\/bots/i

export function isAutomatedBrowser(nav?: { webdriver?: boolean; userAgent?: string }): boolean {
  return !!nav && (nav.webdriver === true || BOT.test(nav.userAgent || ''))
}

export function errorMessage(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) return String(error.message)
  return String(error)
}

/** HTTP status carried by H3 / ofetch errors, if any. */
export function errorStatus(error: unknown): number | undefined {
  const e = error as { statusCode?: unknown; status?: unknown } | null
  const status = Number(e?.statusCode ?? e?.status)
  return Number.isInteger(status) && status >= 100 ? status : undefined
}

/** On the server (`path` = the request) a failed fetch is our own API being down, not a visitor's connection. */
export function isReportable(error: unknown, { server = false, path = '' } = {}): boolean {
  const status = errorStatus(error)
  if (status && status < 500) return false
  if (server) return !isAbandonedLiveRequest(error, path)
  const message = errorMessage(error)
  if (NOISE.some((pattern) => pattern.test(message))) return false
  const stack = (error as { stack?: unknown } | null)?.stack
  return !(typeof stack === 'string' && EXTENSION_FRAME.test(stack))
}

/**
 * The live feed drops a slow visitor's half-sent request when it closes that
 * visitor's session, and the proxy in front of it reads that as a failed fetch.
 * A connection cut while it was being made (`connect ECONNRESET`) is the feed
 * restarting with a deploy. The browser reconnects by itself in both cases.
 */
function isAbandonedLiveRequest(error: unknown, path: string): boolean {
  return path.startsWith('/live-io/') && causedBy(error, /^(?:other side closed$|connect ECONNRESET\b)/)
}

/** Nothing listens on the live feed's port: it is down, or a deploy is starting it again. */
export function isLiveFeedRefused(error: unknown, path = ''): boolean {
  return path.startsWith('/live-io/') && causedBy(error, /^connect ECONNREFUSED\b/)
}

function causedBy(error: unknown, message: RegExp): boolean {
  for (let e = error as { message?: unknown; cause?: unknown } | undefined, depth = 0; e && depth < 5; e = e.cause as typeof e, depth++) {
    if (message.test(String(e.message))) return true
  }
  return false
}

/**
 * Tells a restart from an outage: true once failures have gone on for `afterMs`. A spell of
 * `quietMs` without any starts the count again: longer than the gaps between the few visitors
 * of a quiet hour, shorter than the time between two deploys.
 */
export function createOutageGate({ afterMs, quietMs }: { afterMs: number, quietMs: number }) {
  let first = 0
  let last = -Infinity
  return (now = Date.now()): boolean => {
    if (now - last >= quietMs) first = now
    last = now
    return now - first >= afterMs
  }
}

/** Query strings (sign-in links carry codes there), e-mails and long tokens never leave. */
export function scrubText(text: string): string {
  return text
    .replace(/(https?:\/\/[^\s?#"']+)[?#][^\s"')]*/gi, '$1')
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[email]')
    .replace(/\b[\w-]{20,}\.[\w-]{20,}\.[\w-]{10,}\b/g, '[token]')
    .slice(0, 500)
}

interface ReportEvent {
  message?: string
  request?: unknown
  user?: unknown
  server_name?: string
  breadcrumbs?: unknown
  extra?: unknown
  exception?: { values?: Array<{ value?: string; stacktrace?: { frames?: Array<{ filename?: string; abs_path?: string }> } }> }
}

/** Last step before an event leaves: no visitor data, only the error itself. */
export function scrubEvent<T extends object>(event: T, url?: string): T {
  const e = event as ReportEvent
  delete e.user
  delete e.breadcrumbs
  delete e.server_name
  delete e.extra // the SDK copies a thrown plain object here, whatever it holds
  if (url) e.request = { url: scrubText(url) }
  else delete e.request
  if (e.message) e.message = scrubText(e.message)
  for (const value of e.exception?.values ?? []) {
    if (value.value) value.value = scrubText(value.value)
    for (const frame of value.stacktrace?.frames ?? []) {
      if (frame.filename) frame.filename = scrubText(frame.filename)
      if (frame.abs_path) frame.abs_path = scrubText(frame.abs_path)
    }
  }
  return event
}

/** Two errors that differ only in a number are the same error. */
function errorKey(error: unknown): string {
  return errorMessage(error).replace(/\d+/g, '#').slice(0, 200)
}

/**
 * Lets an error through once per `repeatMs` and at most `max` per `windowMs`.
 * A render loop repeats one error thousands of times (4,571 GA4 exceptions from
 * 358 people in December 2026), and the Sentry quota is shared between sites.
 */
export function createErrorGate(options: { max: number; windowMs: number; repeatMs: number }) {
  const seen = new Map<string, number>()
  let windowStart = 0
  let count = 0
  return (error: unknown, now = Date.now()): boolean => {
    const key = errorKey(error)
    const last = seen.get(key)
    if (last !== undefined && now - last < options.repeatMs) return false
    if (now - windowStart >= options.windowMs) {
      windowStart = now
      count = 0
      seen.clear()
    }
    if (count >= options.max) return false
    count++
    seen.set(key, now)
    return true
  }
}

/**
 * Once a day per browser for each error, and at most `max` a day, so a bug that
 * every page load hits does not send one event per page load.
 */
export function firstToday(storage: Pick<Storage, 'getItem' | 'setItem'>, error: unknown, now = Date.now(), max = 10): boolean {
  const day = Math.floor(now / 86_400_000)
  const key = errorKey(error)
  try {
    const saved = JSON.parse(storage.getItem(REPORTED_KEY) || 'null') as { day: number; keys: string[] } | null
    const keys = saved?.day === day && Array.isArray(saved.keys) ? saved.keys : []
    if (keys.includes(key) || keys.length >= max) return false
    storage.setItem(REPORTED_KEY, JSON.stringify({ day, keys: [...keys, key] }))
  } catch {
    // Storage blocked or full: the per-load gate still applies.
  }
  return true
}
const REPORTED_KEY = 'wf-reported-errors'

/** Nothing is collected beyond the error: SDK v11 collects much more by default. */
export const NO_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: { request: false, response: false },
  httpBodies: [] as [],
  urlQueryParams: false,
  genAI: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  graphQL: { document: false, variables: false },
  mcp: { inputs: false, outputs: false },
  stackFrameVariables: false
}

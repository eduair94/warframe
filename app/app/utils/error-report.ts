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
  /webkit\.messageHandlers|__firefox__|instantSearchSDK|Extension context invalidated/i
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

export function isReportable(error: unknown): boolean {
  const status = errorStatus(error)
  if (status && status < 500) return false
  const message = errorMessage(error)
  if (NOISE.some((pattern) => pattern.test(message))) return false
  const stack = (error as { stack?: unknown } | null)?.stack
  return !(typeof stack === 'string' && EXTENSION_FRAME.test(stack))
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
  exception?: { values?: Array<{ value?: string }> }
}

/** Last step before an event leaves: no visitor data, only the error itself. */
export function scrubEvent<T extends object>(event: T, url?: string): T {
  const e = event as ReportEvent
  delete e.user
  delete e.breadcrumbs
  delete e.server_name
  if (url) e.request = { url: scrubText(url) }
  else delete e.request
  if (e.message) e.message = scrubText(e.message)
  for (const value of e.exception?.values ?? []) {
    if (value.value) value.value = scrubText(value.value)
  }
  return event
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
    const key = errorMessage(error).replace(/\d+/g, '#').slice(0, 200)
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

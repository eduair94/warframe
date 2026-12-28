/**
 * Browser errors to Sentry. Inert unless NUXT_PUBLIC_SENTRY_DSN is set, which
 * only ecosystem.config.js (production) does. Five different errors per page
 * load at most, each once a day per browser; see utils/error-report.ts for what is left out and why.
 */
import { createErrorGate, firstToday, isAutomatedBrowser, isReportable } from '~/utils/error-report'

export default defineNuxtPlugin((nuxtApp) => {
  const dsn = String(useRuntimeConfig().public.sentryDsn || '')
  if (!dsn || isAutomatedBrowser(navigator)) return

  const allow = createErrorGate({ max: 5, windowMs: Infinity, repeatMs: Infinity })
  const router = useRouter()
  let mounted = false
  nuxtApp.hook('app:mounted', () => { mounted = true })

  const report = (source: string, error: unknown, extra: Record<string, string> = {}) => {
    try {
      if (!error || !isReportable(error) || !allow(error) || !firstToday(localStorage, error)) return
      const tags = {
        runtime: 'browser',
        source,
        phase: mounted ? 'mounted' : 'startup',
        page: String(router.currentRoute.value.name ?? 'unknown'),
        ...extra
      }
      import('~/services/sentryClient').then(({ sendError }) => sendError(dsn, error, tags)).catch(() => {})
    } catch {
      // Reporting an error must never cause another one.
    }
  }

  nuxtApp.hook('vue:error', (error, instance, info) => {
    const component = instance?.$options?.__name || instance?.$options?.name
    report('vue', error, { ...(component ? { component } : {}), lifecycle: String(info).slice(0, 60) })
  })
  nuxtApp.hook('app:error', (error) => report('app', error))
  window.addEventListener('error', (event) => report('window', event.error))
  window.addEventListener('unhandledrejection', (event) => report('promise', event.reason))
})

/**
 * Nitro (SSR and /api) errors to Sentry. Same rules as the browser plugin; the
 * DSN comes from ecosystem.config.js, so dev, tests and CI builds report nothing.
 */
import * as Sentry from '@sentry/node'
import { createErrorGate, errorStatus, isReportable, NO_DATA_COLLECTION, scrubEvent } from '../../app/utils/error-report'

export default defineNitroPlugin((nitroApp) => {
  const dsn = String(useRuntimeConfig().public.sentryDsn || '')
  if (!dsn) return

  Sentry.init({
    dsn,
    environment: 'production',
    // Errors only. Nitro already handles uncaught errors without exiting, so the
    // SDK's process handlers (and its instrumentation) stay out.
    defaultIntegrations: false,
    enableRuntimeChannelInjection: false,
    integrations: [Sentry.linkedErrorsIntegration(), Sentry.dedupeIntegration()],
    dataCollection: NO_DATA_COLLECTION,
    beforeSend: (event) => scrubEvent(event)
  })

  const allow = createErrorGate({ max: 20, windowMs: 3_600_000, repeatMs: 3_600_000 })
  nitroApp.hooks.hook('error', (error, { event }) => {
    const cause = (error as { cause?: unknown }).cause
    const original = cause instanceof Error ? cause : error
    if (!isReportable(error, { server: true }) || !allow(original)) return
    const status = errorStatus(error)
    Sentry.captureException(original, {
      tags: {
        runtime: 'nitro',
        path: (event?.path || 'unknown').split('?')[0]!.slice(0, 180),
        ...(status ? { http_status: String(status) } : {})
      }
    })
  })
  nitroApp.hooks.hook('close', async () => { await Sentry.flush(2000) })
})

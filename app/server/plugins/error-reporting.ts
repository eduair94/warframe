/**
 * Nitro (SSR and /api) errors to Sentry. Same rules as the browser plugin; the
 * DSN comes from ecosystem.config.js, so dev, tests and CI builds report nothing.
 *
 * It uses @sentry/core, not @sentry/node: the instrumentation, bundler plugins and
 * native parser that come with the latter are not needed here, and the build runs
 * close to its 4 GB heap (see `vite.json` in nuxt.config.ts).
 */
import { createStackParser, createTransport, dedupeIntegration, linkedErrorsIntegration, Scope } from '@sentry/core'
import { nodeStackLineParser, ServerRuntimeClient } from '@sentry/core/server'
import { createErrorGate, createOutageGate, errorStatus, isLiveFeedRefused, isReportable, NO_DATA_COLLECTION, scrubEvent } from '../../app/utils/error-report'

export default defineNitroPlugin((nitroApp) => {
  const dsn = String(useRuntimeConfig().public.sentryDsn || '')
  if (!dsn) return

  const client = new ServerRuntimeClient({
    dsn,
    environment: 'production',
    platform: 'node',
    stackParser: createStackParser(nodeStackLineParser()),
    transport: (options) => createTransport(options, async ({ body }) => {
      const response = await fetch(options.url, {
        method: 'POST',
        body: body as BodyInit,
        headers: options.headers,
        signal: AbortSignal.timeout(10_000)
      })
      await response.arrayBuffer() // frees the connection
      return {
        statusCode: response.status,
        headers: {
          'x-sentry-rate-limits': response.headers.get('x-sentry-rate-limits'),
          'retry-after': response.headers.get('retry-after')
        }
      }
    }),
    integrations: [linkedErrorsIntegration(), dedupeIntegration()],
    dataCollection: NO_DATA_COLLECTION,
    beforeSend: (event) => scrubEvent(event)
  })
  client.init()

  const allow = createErrorGate({ max: 20, windowMs: 3_600_000, repeatMs: 3_600_000 })
  const liveFeedIsDown = createOutageGate({ afterMs: 60_000, quietMs: 300_000 })
  nitroApp.hooks.hook('error', (error, { event }) => {
    if (isLiveFeedRefused(error, event?.path) && !liveFeedIsDown()) return
    const cause = (error as { cause?: unknown }).cause
    const original = cause instanceof Error ? cause : error
    if (!isReportable(error, { server: true, path: event?.path }) || !allow(original)) return
    const status = errorStatus(error)
    const scope = new Scope()
    scope.setTags({
      runtime: 'nitro',
      path: (event?.path || 'unknown').split('?')[0]!.slice(0, 180),
      ...(status ? { http_status: String(status) } : {})
    })
    client.captureException(original, { originalException: original }, scope)
  })
  nitroApp.hooks.hook('close', async () => { await client.flush(2000) })
})

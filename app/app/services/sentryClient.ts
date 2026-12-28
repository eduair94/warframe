// Loaded only when an error has already happened (plugins/error-reporting.client.ts),
// so a visit without errors never downloads the SDK.
import { captureException, dedupeIntegration, init, linkedErrorsIntegration } from '@sentry/browser'
import { NO_DATA_COLLECTION, scrubEvent } from '~/utils/error-report'

let ready = false

export function sendError(dsn: string, error: unknown, tags: Record<string, string>) {
  if (!ready) {
    init({
      dsn,
      environment: 'production',
      // Errors only: no tracing, replay, breadcrumbs or session pings.
      defaultIntegrations: false,
      integrations: [linkedErrorsIntegration(), dedupeIntegration()],
      dataCollection: NO_DATA_COLLECTION,
      beforeSend: (event) => scrubEvent(event, window.location.origin + window.location.pathname)
    })
    ready = true
  }
  captureException(error, { tags })
}

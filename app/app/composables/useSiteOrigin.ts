/**
 * The site's public address without a trailing slash, for canonical and JSON-LD URLs.
 *
 * `useSiteConfig()` fills its answer through a `watchEffect`, which Vue does not run
 * once the visitor has left the page: a page whose data arrives after that reads
 * `url` as undefined (Sentry WARFRAME-7). Nobody sees that page, so the browser's
 * own origin is enough there.
 */
export function useSiteOrigin(): string {
  const url = useSiteConfig().url || (import.meta.client ? window.location.origin : '')
  return url.replace(/\/+$/, '')
}

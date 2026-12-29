import { handoffPage, planMove } from '../utils/site-move'

export default defineEventHandler((event) => {
  const move = planMove({
    method: event.method,
    host: getRequestHeader(event, 'host') || '',
    path: event.path,
    cookie: getRequestHeader(event, 'cookie'),
    secFetchDest: getRequestHeader(event, 'sec-fetch-dest'),
    secFetchSite: getRequestHeader(event, 'sec-fetch-site'),
    userAgent: getRequestHeader(event, 'user-agent')
  }, useRuntimeConfig().siteOrigin)
  if (move.kind === 'none') return

  // The answer depends on the browser, so nobody in between may keep it.
  setResponseHeader(event, 'cache-control', 'private, no-cache')
  setResponseHeader(event, 'vary', 'Cookie, Sec-Fetch-Dest, Sec-Fetch-Site, User-Agent')
  if (move.kind === 'redirect') return sendRedirect(event, move.to, 301)
  setResponseHeader(event, 'content-type', 'text/html; charset=utf-8')
  return handoffPage(move.to)
})

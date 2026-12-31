/** Pictures of warframe.market, named by path in the data of the pages. A crawler that takes those paths for links
 *  asked for 1 400 of them an hour, and each one went through the app and four lines of the log. */
const PICTURE_PATH = /\/(?:items\/images|sub_icons)\//

/** An address with an escape that is no text (/set/%FF) names no page: say so at once. Without this the
 *  page asked the API for it, retried, and answered 500 after seven seconds. */
export default defineEventHandler((event) => {
  const path = event.path.split('?')[0]!
  try {
    decodeURIComponent(path)
  } catch {
    throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  }
  if (PICTURE_PATH.test(path)) {
    // Not createError: for a client that accepts HTML, as this crawler does, that draws the whole error page.
    setResponseStatus(event, 404)
    return send(event, 'Not Found', 'text/plain')
  }

  // `event.path` comes decoded; a redirect needs the address as the browser sent it.
  const address = event.node.req.url || '/'
  const tidy = tidyAddress(address)
  if (tidy !== address && (event.method === 'GET' || event.method === 'HEAD')) return sendRedirect(event, tidy, 301)
})

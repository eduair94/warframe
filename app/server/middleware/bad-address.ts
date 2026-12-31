/** Pictures of warframe.market, named by path in the data of the pages. A crawler that takes those paths for links
 *  asked for 1 400 of them an hour, and each one went through the app and four lines of the log. */
const PICTURE_PATH = /\/(?:items\/images|sub_icons)\//

/** An address with an escape that is no text (/set/%FF) names no page: say so at once. Without this the
 *  page asked the API for it, retried, and answered 500 after seven seconds. */
export default defineEventHandler((event) => {
  const [path, query] = event.path.split(/\?(.*)/s) as [string, string?]
  try {
    decodeURIComponent(path)
  } catch {
    throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  }
  if (PICTURE_PATH.test(path)) throw createError({ statusCode: 404, statusMessage: 'Not Found' })

  const tidy = tidyAddress(path)
  if (tidy !== path && (event.method === 'GET' || event.method === 'HEAD')) {
    return sendRedirect(event, query === undefined ? tidy : `${tidy}?${query}`, 301)
  }
})

/** An address with an escape that is no text (/set/%FF) names no page: say so at once. Without this the
 *  page asked the API for it, retried, and answered 500 after seven seconds. */
export default defineEventHandler((event) => {
  const path = event.path.split('?')[0]!
  try {
    decodeURIComponent(path)
  } catch {
    throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  }
})

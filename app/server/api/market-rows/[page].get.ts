import { MARKET_ROWS, packAnalytics } from '../../../app/utils/analytics-rows'

/** The rows of one page (see useLateMarketAnalytics), packed: the whole answer of the API is 200 KB more on a phone. */
export default defineEventHandler(async (event) => {
  const page = getRouterParam(event, 'page') ?? ''
  if (!Object.hasOwn(MARKET_ROWS, page)) throw createError({ statusCode: 404 })
  const { apiInternal, public: { apiURL } } = useRuntimeConfig(event)
  const answer = await $fetch<Parameters<typeof packAnalytics>[0]>(`${apiInternal || apiURL}/market_analytics`)
  if (!answer?.items?.length) throw createError({ statusCode: 503 })
  return packAnalytics(answer, [...MARKET_ROWS[page as keyof typeof MARKET_ROWS]])
})

import { packAnalytics, unpackAnalytics, type AnalyticsField, type AnalyticsItem, type AnalyticsMeta } from '~/utils/analytics-rows'
import { fetchMarketData } from '~/utils/market-fetch'

/** The rows of `/market_analytics` with the fields the page names. A field missing from the list reads as
 *  `undefined`, so scripts/analytics-rows.test.mjs compares each page with its list. */
export async function useMarketAnalytics<F extends AnalyticsField>(
  key: string,
  fields: F[],
  keep?: (item: AnalyticsItem) => boolean
) {
  const base = useApiBase()
  const { data, error } = await useAsyncData(key, async () =>
    packAnalytics(await fetchMarketData<{ meta: AnalyticsMeta; items: AnalyticsItem[] }>(`${base}/market_analytics`), fields, keep))
  return {
    items: computed<any[]>(() => unpackAnalytics<F>(data.value)),
    meta: computed<AnalyticsMeta>(() => data.value?.meta ?? { count: 0, maxHistoryDays: 0 }),
    loadError: computed(() => !!error.value)
  }
}

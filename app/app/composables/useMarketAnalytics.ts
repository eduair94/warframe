import { MARKET_ROWS, packAnalytics, unpackAnalytics, type AnalyticsField, type AnalyticsItem, type AnalyticsMeta, type PackedAnalytics } from '~/utils/analytics-rows'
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

/** The same rows for a page that lists most of the market: 330 KB that travel after the page, and not inside it. */
export async function useLateMarketAnalytics<P extends keyof typeof MARKET_ROWS>(page: P) {
  const base = useApiBase()
  const { data, failed, ready, arrived, retry } = useLateData(() => import.meta.server
    ? fetchMarketData<{ meta: AnalyticsMeta; items: AnalyticsItem[] }>(`${base}/market_analytics`).then((answer) => packAnalytics(answer, [...MARKET_ROWS[page]]))
    : fetchMarketData<PackedAnalytics>(`/api/market-rows/${page}`))
  const rows = {
    items: computed<any[]>(() => unpackAnalytics<(typeof MARKET_ROWS)[P][number]>(data.value)),
    // The page picks its period with it before the rows arrive.
    meta: useOpeningView<AnalyticsMeta>(`${page}-meta`, () => ready.value, () => data.value?.meta ?? { count: 0, maxHistoryDays: 0 }),
    loadError: failed,
    ready,
    retry
  }
  await arrived
  return rows
}

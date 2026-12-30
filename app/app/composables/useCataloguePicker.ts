import { catalogueAddress } from '~/utils/catalogue'
import { meantSlug } from '~/utils/entity-slug'
import { fetchMarketData } from '~/utils/market-fetch'
import type { WarframeItem } from '~/stores/items'

/**
 * The catalogue on a page that ships without it (/set/ash_prime_set, see ITEM_PAGES in utils/catalogue.ts):
 * the search box asks for it when somebody goes to use it.
 */
export function useCataloguePicker() {
  const items = useItemsStore()
  const { t } = useI18n()
  const url = catalogueAddress(useApiBase())
  const nuxtApp = useNuxtApp()

  /** For `v-bind` on the search box. */
  const pickerProps = computed(() => ({
    loading: items.requested,
    noDataText: items.allItems.length ? undefined : t(items.failed ? 'marketFreshness.loadError' : 'marketFreshness.loading'),
    'onUpdate:focused': (focused: boolean) => {
      if (focused && !items.allItems.length) items.requestCatalogue()
    },
  }))

  /**
   * The item meant by an address that does not exist, or null. Only for a page that answered 404: it reads the
   * whole catalogue. The browser does not repeat what the server already tried.
   */
  async function meantItem(kind: 'set' | 'relic', written: string | undefined): Promise<string | null> {
    if (nuxtApp.isHydrating) return null
    const known = items.allItems.length
      ? items.allItems
      : await fetchMarketData<WarframeItem[]>(url, { timeout: 10_000 }).catch(() => [])
    return meantSlug(kind, written, known ?? [])
  }

  return { pickerProps, meantItem }
}

import { watch, type Ref, type WatchSource } from 'vue'
import { useItemsStore } from '~/stores/items'
import { useTranslationsStore } from '~/stores/translations'

/**
 * Puts a paged list back on its first page when the reader changes what it shows. The catalogue also refreshes by
 * itself every two minutes (app.vue), and the translated names can arrive after the page: both recompute the same lists,
 * and then the reader stays on the page they were on.
 */
export function usePageReset(list: WatchSource | WatchSource[], page: Ref<number>, pageCount: Readonly<Ref<number>>) {
  const store = useItemsStore()
  const translations = useTranslationsStore()
  const data = () => [store.allItems, ...Object.values(translations.maps)]
  // True only while Vue works through one refresh: a list that does not depend on that data never sees it.
  let refreshed = false
  watch(data, () => { refreshed = true }, { flush: 'sync' })
  watch(data, () => { refreshed = false }, { flush: 'post' })
  watch(list, () => {
    page.value = refreshed ? Math.min(page.value, pageCount.value) : 1
  })
}

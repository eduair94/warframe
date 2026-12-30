import { watch, type Ref, type WatchSource } from 'vue'
import { useItemsStore } from '~/stores/items'

/**
 * Puts a paged list back on its first page when the reader changes what it shows. The catalogue also refreshes by
 * itself every two minutes (app.vue), which recomputes the same lists: then the reader stays on the page they were on.
 */
export function usePageReset(list: WatchSource | WatchSource[], page: Ref<number>, pageCount: Readonly<Ref<number>>) {
  const store = useItemsStore()
  // True only while Vue works through one refresh: a list that does not depend on the catalogue never sees it.
  let refreshed = false
  watch(() => store.allItems, () => { refreshed = true }, { flush: 'sync' })
  watch(() => store.allItems, () => { refreshed = false }, { flush: 'post' })
  watch(list, () => {
    page.value = refreshed ? Math.min(page.value, pageCount.value) : 1
  })
}

/**
 * An answer too big for the document. The server reads it to draw the page and sends only what it drew (see
 * useOpeningView); the browser brings its own copy once the page is up. On a phone those rows were read and revived
 * before the page could answer a tap. Wait for `arrived` before using `data` in setup: a move inside the site then
 * waits for the answer, as with useAsyncData. A page the server draws without these rows passes `server: false`.
 */
export function useLateData<T>(load: () => Promise<T | null>, { server = true } = {}) {
  const nuxtApp = useNuxtApp()
  const data = shallowRef<T | null>(null)
  const failed = ref(false)
  const ready = computed(() => data.value !== null)
  const settled = computed(() => failed.value || ready.value)
  const read = async () => {
    failed.value = false
    data.value = await load().catch(() => null)
    failed.value = data.value === null
  }
  let arrived = Promise.resolve()
  if (import.meta.client && nuxtApp.isHydrating) onNuxtReady(read)
  else if (import.meta.client || server) {
    arrived = read()
    onServerPrefetch(() => arrived)
  }
  return { data, failed, ready, settled, arrived, retry: read }
}

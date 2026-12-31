/**
 * What a page shows before its data reaches the browser. The server works it out from all the rows and sends the
 * result, not the rows: the first render of the browser is the same as that of the server, and the data can wait.
 */
export function useOpeningView<T>(key: string, settled: () => boolean, view: () => T) {
  const sent = useState<T | null>(`opening:${key}`, () => null)
  const shown = computed<T>(() => (import.meta.client && !settled() ? sent.value : null) ?? view())
  // Read at the end, when the page has all it draws with: here some of it is not declared yet.
  if (import.meta.server) useNuxtApp().hook('app:rendered', () => { sent.value = shown.value })
  return shown
}

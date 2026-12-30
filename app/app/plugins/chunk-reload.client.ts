/**
 * A page is a script of its own. When it does not download, the site loads that page from the server instead, as Nuxt's
 * own plugin does (switched off in `nuxt.config.ts`). The difference: without a connection that load replaced the page
 * someone was reading with the browser's error screen, so here it waits for the connection.
 */
export default defineNuxtPlugin((nuxtApp) => {
  const router = useRouter()
  const waiting = useState<string>('page-waiting', () => '')
  const failed = new Set<unknown>()
  const load = (path: string) => {
    waiting.value = ''
    reloadNuxtApp({ path, persistState: true })
  }

  router.beforeEach(() => {
    failed.clear()
    waiting.value = ''
  })
  nuxtApp.hook('app:chunkError', ({ error }) => { failed.add(error) })
  // A new version of the site is out: its pages come from the server.
  nuxtApp.hook('app:manifest:update', () => { router.beforeResolve(to => load(to.fullPath)) })
  router.onError((error, to) => {
    if (!failed.has(error)) return
    if (navigator.onLine) load(to.fullPath)
    else waiting.value = to.fullPath
  })
  window.addEventListener('online', () => { if (waiting.value) load(waiting.value) })
})

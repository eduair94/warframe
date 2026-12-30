/**
 * A page is a script of its own. When it does not download, the site loads that page from the server instead, as Nuxt's
 * own plugin does (switched off in `nuxt.config.ts`). The difference: without a connection that load replaced the page
 * someone was reading with the browser's error screen, so here it waits until the site answers.
 */
export default defineNuxtPlugin((nuxtApp) => {
  const router = useRouter()
  /** The page the notice speaks about (OfflineNotice). */
  const waiting = useState<string>('page-waiting', () => '')
  const failed = new Set<unknown>()
  let wanted = ''

  /** A phone on a Wi-Fi without internet says it is online: only an answer proves it. */
  async function siteAnswers(): Promise<boolean> {
    if (!navigator.onLine) return false
    try {
      await fetch('/robots.txt', { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(5000) })
      return true
    } catch {
      return false
    }
  }

  const load = (path: string) => reloadNuxtApp({ path, persistState: true })

  async function open(path: string) {
    wanted = path
    while (wanted === path && !await siteAnswers()) {
      if (wanted === path) waiting.value = path
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 5000)
        window.addEventListener('online', () => resolve(), { once: true })
      })
    }
    if (wanted !== path) return
    waiting.value = ''
    load(path)
  }

  router.beforeEach((to, from) => {
    failed.clear()
    // A filter of the page being read also passes here; the page asked for is still wanted.
    if (to.path === from.path) return
    wanted = ''
    waiting.value = ''
  })
  nuxtApp.hook('app:chunkError', ({ error }) => { failed.add(error) })
  // A new version of the site is out: its pages come from the server.
  nuxtApp.hook('app:manifest:update', () => {
    router.beforeResolve(async (to, from) => {
      if (to.path === from.path) return
      if (await siteAnswers()) return void load(to.fullPath)
      void open(to.fullPath)
      return false
    })
  })
  router.onError((error, to) => {
    if (failed.has(error)) void open(to.fullPath)
  })
})

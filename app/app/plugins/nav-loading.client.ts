// Drives the global #spinner-wrapper overlay (rendered by <LoadingBar/> in
// app.vue) on client-side navigation — the Nuxt 4 replacement for the old
// Nuxt 2 `loading` component. The old app showed the overlay on every route
// change so sidebar clicks (even to a cached chunk) gave feedback; pages then
// dismiss it in their own onMounted. Here `page:start` shows it and each page
// hides it on mount, with a `page:finish` backstop and a safety timeout so it
// can never get stuck.
export default defineNuxtPlugin((nuxtApp) => {
  if (!import.meta.client) return

  const el = () => document.getElementById('spinner-wrapper')
  const show = () => {
    const e = el()
    if (e) e.style.display = 'flex'
  }
  const hide = () => {
    const e = el()
    if (e) e.style.display = 'none'
  }

  let shownAt = 0
  let safety: ReturnType<typeof setTimeout> | null = null
  let hideTimer: ReturnType<typeof setTimeout> | null = null

  const start = () => {
    if (hideTimer) {
      clearTimeout(hideTimer)
      hideTimer = null
    }
    shownAt = Date.now()
    show()
    // Never let the overlay get stuck if a page never hides it.
    if (safety) clearTimeout(safety)
    safety = setTimeout(hide, 15000)
  }

  const finish = () => {
    if (safety) {
      clearTimeout(safety)
      safety = null
    }
    // Keep it visible a minimum time so instant/cached transitions read as a
    // deliberate loading state instead of a flash. Pages that finish sooner
    // (their onMounted hide) win — that's the correct content-ready timing.
    const MIN_VISIBLE = 350
    const elapsed = Date.now() - shownAt
    if (hideTimer) clearTimeout(hideTimer)
    hideTimer = setTimeout(hide, Math.max(0, MIN_VISIBLE - elapsed))
  }

  // `page:start` comes only once the code of the next page has arrived. On a slow
  // phone that is seconds after the tap, with nothing on screen: people tapped again
  // and left. Filters and in-page anchors change the address too, but not the path.
  const router = useRouter()
  router.beforeEach((to, from) => { if (to.path !== from.path && !nuxtApp.isHydrating) start() })
  router.afterEach((_to, _from, failure) => { if (failure) finish() })
  router.onError(finish)

  nuxtApp.hook('page:start', start)
  nuxtApp.hook('page:finish', finish)
  // The only signal of a page that stays mounted when its address changes (foundry tabs).
  nuxtApp.hook('page:loading:end', finish)
})

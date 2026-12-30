/**
 * A page opened from the middle of another starts at its top (or, with "Back", where it was left) in the same
 * frame that shows it. Nuxt waits for the next frames: the new page was drawn scrolled, and then it jumped.
 */
export default defineNuxtPlugin((nuxtApp) => {
  const router = useRouter()
  let moved = false
  let target: { left: number; top: number } | null = null
  router.options.history.listen(() => { moved = true })
  router.afterEach((to, from, failure) => {
    const back = moved
    moved = false
    // The first page, a filter of the same page and an address with `#` keep what the router does.
    target = failure || !from.matched.length || to.path === from.path || to.hash
      ? null
      : back ? window.history.state?.scroll ?? null : { left: 0, top: 0 }
  })
  nuxtApp.hook('page:finish', () => {
    if (target) window.scrollTo({ ...target, behavior: 'instant' })
    target = null
  })
})

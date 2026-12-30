import type { Router, RouterScrollBehavior } from 'vue-router'

/**
 * A page opened from the middle of another starts at its top (or, with "Back" and "Forward", where it was left) in
 * the same frame that shows it. Nuxt waits for the next frames: the new page was drawn scrolled, and then it jumped.
 */
export default defineNuxtPlugin((nuxtApp) => {
  const { options } = useRouter() as Router
  let own: Router['options']['scrollBehavior']
  const withPage: RouterScrollBehavior = (to, from, saved) => {
    // The first page, a filter of the same page and an address with `#` keep what Nuxt does.
    if (!from.matched.length || to.path === from.path || (to.hash && !saved)) return own?.(to, from, saved)
    return new Promise((resolve) => {
      const show = () => resolve({ ...(saved ?? { left: 0, top: 0 }), behavior: 'instant' })
      nuxtApp.hooks.hookOnce('page:finish', show)
      nuxtApp.hooks.hookOnce('page:loading:end', show) // a page that was not drawn again
    })
  }
  // Nuxt puts its own function in place in this same hook, just before.
  nuxtApp.hook('app:created', () => {
    own = options.scrollBehavior
    options.scrollBehavior = withPage
  })
})

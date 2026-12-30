/**
 * "Back" with a dialog or the menu open closes it and stays on the page, as in any app of the phone.
 *
 * Vuetify does this too, but not when the page to go back to wrote its address with `replace`, and the page a
 * visitor arrives at always did: open a detail on the second page, press "Back", and the page was gone.
 */
const LAYERS = '.v-dialog.v-overlay--active, .v-navigation-drawer--temporary.v-navigation-drawer--active'

export default defineNuxtPlugin(() => {
  const router = useRouter()
  let back = false
  // Not `popstate`: the browser calls the router's own listener first, and the guards run before ours. This one
  // is called together with the router, and not when the router undoes a "Back" that was refused.
  router.options.history.listen(() => { back = true })
  router.beforeEach((to, from) => {
    if (!back || to.path === from.path || !document.querySelector(LAYERS)) return
    // Each one already closes, and gives the focus back, with this key.
    const target = document.activeElement ?? document.body
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    return false
  })
  router.afterEach(() => { back = false })
})

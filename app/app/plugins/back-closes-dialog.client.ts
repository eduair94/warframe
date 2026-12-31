import type { Router } from 'vue-router'

/**
 * "Back" with a dialog or the menu open closes it and stays on the page, as in any app of the phone.
 *
 * An open layer is an entry of the history on top of its page, with the same address. Without it "Back" has
 * nothing to take out: for somebody who came straight from a search, it left the site. The entry goes away with
 * the layer, so the next "Back" is the one of the page. vue-router never learns about it: for the router an entry
 * with the same address is one more visit, with its guards and its page view.
 */
const LAYERS = '.v-dialog.v-overlay--active, .v-navigation-drawer--temporary.v-navigation-drawer--active'
/** The browser answers in a few milliseconds. If it never did, the page could not be left. */
const ANSWER_MS = 1000

export default defineNuxtPlugin({
  name: 'back-closes-dialog',
  // Before the router (-20). The browser calls the listeners of `popstate` in the order they were added, the ones of
  // the capture phase too, and the router must not hear of the entry of a layer.
  order: -30,
  setup(nuxtApp) {
    let router: Router
    /** The entry of the layer is the current one. */
    let onTop = false
    /** Our own step back, on its way. */
    let leaving: Promise<void> | undefined
    let arrived: (() => void) | undefined

    function takeOut() {
      leaving ??= new Promise<void>((resolve) => {
        const timer = setTimeout(() => arrived?.(), ANSWER_MS)
        arrived = () => {
          clearTimeout(timer)
          onTop = false
          leaving = arrived = undefined
          resolve()
        }
        window.history.back()
      })
      return leaving
    }

    async function sync() {
      await leaving
      const open = !!document.querySelector(LAYERS)
      if (open === onTop) return
      if (!open) return takeOut()
      window.history.pushState({ ...window.history.state, layer: true }, '')
      onTop = true
    }

    window.addEventListener('popstate', (event) => {
      if (arrived) {
        event.stopImmediatePropagation()
        return arrived()
      }
      const wasOnTop = onTop
      onTop = !!event.state?.layer
      // "Forward" to the entry of a layer that is closed.
      if (onTop) {
        event.stopImmediatePropagation()
        return void sync()
      }
      // Several pages at once, from the list of the button: that one is for the router.
      if (!wasOnTop || event.state?.position !== router.options.history.state.position) return
      event.stopImmediatePropagation()
      // Each one already closes, and gives the focus back, with this key.
      const target = document.activeElement ?? document.body
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      // One that stays, or another one under it, needs its entry again.
      setTimeout(sync)
    })

    // Not onNuxtReady: it waits until the browser is idle, and on a phone the first touch comes before that.
    nuxtApp.hooks.hookOnce('app:suspense:resolve', () => {
      router = nuxtApp.$router as Router
      // The next page takes the place of the layer.
      router.beforeEach(async () => {
        if (onTop) await takeOut()
      })
      router.afterEach(() => { setTimeout(sync) })
      // Loaded again with a layer open: the layer is gone and its entry is not.
      onTop = !!window.history.state?.layer
      delete router.options.history.state.layer
      void sync()
      // Vuetify adds the box of the dialogs with the first one.
      const watcher = new MutationObserver(() => {
        attach()
        void sync()
      })
      function attach() {
        watcher.observe(document.body, { childList: true })
        for (const box of document.querySelectorAll('.v-overlay-container, #site-navigation')) {
          watcher.observe(box, { subtree: box.id !== 'site-navigation', childList: box.id !== 'site-navigation', attributeFilter: ['class'] })
        }
      }
      attach()
    })
  },
})

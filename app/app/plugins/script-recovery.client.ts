/**
 * Keeps the server-rendered page on screen when one of its scripts does not
 * download at the start.
 *
 * Nuxt answers that failure by mounting the error page over a page that is
 * already there with its prices and links, and it stays there after the network
 * comes back (Sentry WARFRAME-2, visitors in China). Here the app is not mounted
 * instead: the page reads as it came from the server, its links are plain links,
 * and once every script can be downloaded the page starts again.
 */
import { checkScripts, claimReload, isScriptLoadError, retryDelay } from '~/utils/script-recovery'

export default defineNuxtPlugin({
  name: 'script-recovery',
  setup(nuxtApp) {
    if (!nuxtApp.payload.serverRendered) return
    // Nuxt itself reloads once on the first failure: leave that one alone.
    let leaving = false
    window.addEventListener('beforeunload', () => { leaving = true })

    // The last moment before the page is replaced. The error is read from where
    // Nuxt left it: by the time the `app:error` hook runs it says nothing more.
    // A hook that does not resolve is how a page stays unmounted.
    nuxtApp.hook('app:beforeMount', async () => {
      const error = nuxtApp.payload.error ?? await layoutError()
      if (!isScriptLoadError(error)) return
      void recover(error)
      await new Promise<never>(() => {})
    })

    /** The layout is a script of its own that Nuxt asks for after mounting. */
    async function layoutError(): Promise<unknown> {
      try {
        await import('~/layouts/default.vue')
      } catch (error) {
        return error
      }
    }

    async function recover(error: unknown) {
      const failed = String((error as { message?: unknown }).message).match(/https?:\/\/\S+\.js/)?.[0]
      const preloaded = [...document.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"]')].map((link) => link.href)
      const scripts = [...new Set([...preloaded, ...(failed ? [failed] : [])])]

      for (let attempt = 0; ; attempt++) {
        await new Promise((resolve) => {
          setTimeout(resolve, retryDelay(attempt))
          window.addEventListener('online', resolve, { once: true })
        })
        if (leaving) return
        const state = await checkScripts(scripts, (url) => fetch(url))
        if (leaving) return
        if (state === 'unreachable') continue
        let mayReload = false
        try {
          mayReload = claimReload(sessionStorage, location.pathname)
        } catch {
          // Storage blocked: nothing would count the reloads, and the page could reload forever.
        }
        if (mayReload) return location.reload()
        // The scripts are there and the page still does not start, or the server lost one.
        return void nuxtApp.callHook('app:script-unrecoverable', error)
      }
    }
  }
})

declare module '#app' {
  interface RuntimeNuxtHooks {
    'app:script-unrecoverable': (error: unknown) => void
  }
}

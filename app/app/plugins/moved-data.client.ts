import { trackEvent } from '~/composables/useAnalytics'
import { importMovedData } from '~/utils/moved-data'

/** Runs before anything reads the stored tools (utils/moved-data.ts). */
export default defineNuxtPlugin({
  name: 'moved-data',
  enforce: 'pre',
  setup() {
    try {
      const moved = importMovedData(window.localStorage, window.sessionStorage)
      if (moved) trackEvent('site_move_import', { sections: moved })
    } catch {
      // Storage blocked or full: the site works without the old lists.
    }
  }
})

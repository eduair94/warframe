import { nextTick, toValue, watch, type MaybeRefOrGetter } from 'vue'

/**
 * When something that opened over the page closes, the keyboard goes back to the control that opened it. Vuetify does
 * it only for an activator given to the dialog itself; ours open from a flag, and the reader landed at the page's top.
 */
export function useReturnFocus(isOpen: MaybeRefOrGetter<boolean | undefined>) {
  if (import.meta.server) return
  let opener: Element | null = null
  watch(() => !!toValue(isOpen), async (open) => {
    if (open) {
      opener = document.activeElement
      return
    }
    await nextTick()
    if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    opener = null
  }, { immediate: true })
}

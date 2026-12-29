import type { FeedbackKind } from '~/utils/siteFeedback'

// One form for the whole site: the footer, the menu, an error page and `#suggestion` / `#bug` open the same one.
// Only a click or the browser's address sets these, so nothing leaks between server renders.
const open = ref(false)
const used = ref(false)
const kind = ref<FeedbackKind>('suggestion')

export function useFeedback() {
  const { trackAction } = useAnalytics()

  /** `source`: where the person was, for the statistics. */
  function openFeedback(as: FeedbackKind, source: string) {
    kind.value = as
    used.value = true
    open.value = true
    trackAction('feedback_open', { kind: as, source })
  }

  return { open, used, kind, openFeedback }
}

import { copyText } from '~/utils/copy-text'

/**
 * Copy buttons and rows, each with its own `key`: which one was copied last, and the
 * message itself when the browser refuses to copy (`<ManualCopy>` shows it, selected).
 */
export function useCopyMessage() {
  const { trackAction } = useAnalytics()
  const copiedKey = ref('')
  // `attempt` is the Vue key of <ManualCopy>: a second refusal selects its message again.
  const refused = ref<{ key: string, text: string, attempt: number } | null>(null)
  let attempt = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  async function copyMessage(key: string, text: string): Promise<boolean> {
    const copied = await copyText(text)
    clearTimeout(timer)
    copiedKey.value = copied ? key : ''
    refused.value = copied ? null : { key, text, attempt: ++attempt }
    if (copied) timer = setTimeout(() => (copiedKey.value = ''), 2000)
    else trackAction('copy_refused')
    return copied
  }
  function resetCopy() {
    clearTimeout(timer)
    copiedKey.value = ''
    refused.value = null
  }
  onBeforeUnmount(() => clearTimeout(timer))

  return { copiedKey, refused, copyMessage, resetCopy }
}

import { AccountError } from './useUserApi'

/** Runs one account request at a time and turns what went wrong into text for the person. */
export function useAccountTask() {
  const { t, te } = useI18n()
  const busy = ref(false)
  const error = ref('')

  /** `texts`: what a code means for this action, when the general text says too little. Answers whether it worked. */
  async function run(task: () => Promise<void>, texts: Record<string, string> = {}): Promise<boolean> {
    if (busy.value) return false
    busy.value = true
    error.value = ''
    try {
      await task()
      return true
    } catch (e) {
      const code = e instanceof AccountError ? e.code : 'network'
      error.value = texts[code] ?? t(te(`access.errors.${code}`) ? `access.errors.${code}` : 'access.errors.network')
      return false
    } finally {
      busy.value = false
    }
  }

  return { busy, error, run }
}

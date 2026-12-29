/**
 * The questions a visitor may ask without an account. Counted in the browser, and only when an answer
 * arrived: a question that failed or was stopped is still theirs.
 *
 * Whoever clears the storage starts again. That is fine: the model is paid by the visitor, and the API has
 * its own daily limit for tools.
 */
export const FREE_QUESTIONS = 3
/** Forgotten after this time, like the conversations: /privacy says so. */
const KEEP_MS = 180 * 86_400_000

export interface TrialStore {
  read: () => string | null
  write: (value: string) => unknown
}

export function createTrial({ read, write }: TrialStore) {
  /** For a browser that does not store: the count of this visit still holds. */
  let seen = 0
  const used = () => {
    const [count, at] = (read() ?? '').split(' ').map(Number)
    const stored = Date.now() - (at || 0) < KEEP_MS ? count : 0
    // Another tab may have asked in the meantime: the highest count is the true one.
    return seen = Math.max(seen, stored && Number.isInteger(stored) && stored > 0 ? Math.min(stored, FREE_QUESTIONS) : 0)
  }
  return {
    left: () => FREE_QUESTIONS - used(),
    /** One question was answered. Returns how many are left. */
    spend() {
      seen = Math.min(used() + 1, FREE_QUESTIONS)
      write(`${seen} ${Date.now()}`)
      return FREE_QUESTIONS - seen
    },
  }
}

/** What a question lacks before it can go out. The account goes first: it is the one that cannot be skipped. */
export type Missing = 'account' | 'engine' | ''
export function missingFor({ signedIn, accounts, left, connected }: { signedIn: boolean, /** This deployment has accounts. */ accounts: boolean, left: number, connected: boolean }): Missing {
  if (accounts && !signedIn && left <= 0) return 'account'
  return connected ? '' : 'engine'
}

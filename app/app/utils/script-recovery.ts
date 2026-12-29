/**
 * What to do when one of the page's own scripts does not download while the page
 * starts. Pure and import-free, so the browser plugin and `node --test` share it.
 */

/** Chrome, Firefox and Safari word the same failure in their own way. */
export function isScriptLoadError(error: unknown): boolean {
  const message = String((error as { message?: unknown } | null)?.message ?? error ?? '')
  return /dynamically imported module|importing a module script failed|unable to preload css/i.test(message)
}

export type ScriptState =
  /** Every script is in the browser's cache now: a reload starts the page. */
  | 'ready'
  /** No answer: the visitor's connection. Worth another try later. */
  | 'unreachable'
  /** The server answered that it does not have it: our fault. */
  | 'missing'

/** Downloads the scripts again, which also leaves them cached for the reload. */
export async function checkScripts(
  urls: string[],
  request: (url: string) => Promise<{ ok: boolean; arrayBuffer: () => Promise<unknown> }>
): Promise<ScriptState> {
  const states = await Promise.all(urls.map(async (url): Promise<ScriptState> => {
    try {
      const response = await request(url)
      if (!response.ok) return 'missing'
      await response.arrayBuffer()
      return 'ready'
    } catch {
      return 'unreachable'
    }
  }))
  return states.find((state) => state === 'missing') ?? states.find((state) => state === 'unreachable') ?? 'ready'
}

const RETRY_DELAYS_MS = [1_000, 5_000, 15_000, 45_000]

/** Wait before each try; from the fourth on, one every 45 s. The page stays readable meanwhile. */
export function retryDelay(attempt: number): number {
  return RETRY_DELAYS_MS[Math.min(attempt, RETRY_DELAYS_MS.length - 1)]!
}

const RELOADS_KEY = 'wf.script-reloads'
const MAX_RELOADS = 2
const WINDOW_MS = 10 * 60_000

type Store = Pick<Storage, 'getItem' | 'setItem'>

/**
 * True at most twice in ten minutes for a page, so a script that never works
 * cannot reload the page forever. Without storage there is no count: no reload.
 */
export function claimReload(storage: Store, path: string, now = Date.now()): boolean {
  try {
    const saved = JSON.parse(storage.getItem(RELOADS_KEY) || '{}') as { path?: string; since?: number; count?: number }
    const same = saved.path === path && now - (saved.since ?? 0) < WINDOW_MS
    const count = same ? saved.count ?? 0 : 0
    if (count >= MAX_RELOADS) return false
    storage.setItem(RELOADS_KEY, JSON.stringify({ path, since: same ? saved.since : now, count: count + 1 }))
    return true
  } catch {
    return false
  }
}

/**
 * Second half of the move to tennoledger.com: takes what the old address handed over
 * (server/utils/site-move.ts) and puts it in this origin's storage, once.
 *
 * What is already here wins: someone may have used the new site before opening an old
 * bookmark. Pure apart from the storage it is given, so `node --test` can load it.
 */

export const MOVE_FLAG = 'warframe_moved_v1'
/** Where MOVE_CATCH_SCRIPT leaves the data for the app. */
export const MOVE_STASH = 'warframe_move_pending'

/**
 * Runs in <head>, before the router, analytics or a recording can read the address:
 * the fragment holds the visitor's lists. Only the old site may hand them over, so a
 * crafted link cannot write into anyone's storage.
 */
export const MOVE_CATCH_SCRIPT = `(function(){var h=location.hash;if(h.indexOf('#wf-move=')!==0)return;`
  + `history.replaceState(history.state,'',location.pathname+location.search);`
  + `if(document.referrer.indexOf('https://warframe-app.digitalshopuy.com/')!==0)return;`
  + `try{sessionStorage.setItem('${MOVE_STASH}',decodeURIComponent(h.slice(9)))}catch(e){}})()`

/** The old address's push registration: ended once this one takes over (usePushAlerts.ts). */
export const MOVED_PUSH_DEVICE = 'wf_push_device_moved'

const MAPS = ['warframe_portfolio_v1', 'warframe_vault_v1', 'warframe_settings_v1']
const LISTS = ['warframe_goals_v1', 'warframe_trades_v1']
const FOUNDRY = 'warframe_foundry_v1'

type Json = Record<string, unknown>
const isMap = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value)

function parse(raw: unknown): unknown {
  if (typeof raw !== 'string') return undefined
  try {
    return JSON.parse(raw)
  } catch {
    return undefined
  }
}

/** The old value completed with the current one, or undefined when the old one is unusable. */
export function mergeMoved(key: string, old: unknown, current: unknown): unknown {
  if (MAPS.includes(key)) {
    return isMap(old) ? { ...old, ...(isMap(current) ? current : {}) } : undefined
  }
  if (LISTS.includes(key)) {
    if (!Array.isArray(old)) return undefined
    const here = Array.isArray(current) ? current : []
    const ids = new Set(here.map((row) => (row as Json)?.id))
    return [...here, ...old.filter((row) => isMap(row) && !ids.has(row.id))]
  }
  if (key === FOUNDRY) {
    if (!isMap(old)) return undefined
    const here = isMap(current) ? current : {}
    const union = (field: string) => ({
      ...(isMap(old[field]) ? old[field] : {}),
      ...(isMap(here[field]) ? here[field] : {})
    })
    const list = (value: unknown) => (Array.isArray(value) ? value : [])
    return {
      ...old,
      ...here,
      items: union('items'),
      resources: union('resources'),
      counters: union('counters'),
      excluded: [...new Set([...list(old.excluded), ...list(here.excluded)])]
    }
  }
  return undefined
}

/** Returns how many tools were brought over. */
export function importMovedData(local: Storage, session: Storage): number {
  const pending = session.getItem(MOVE_STASH)
  if (!pending) return 0
  session.removeItem(MOVE_STASH)
  // An old bookmark hands the same lists over every time: only the first one counts,
  // or everything deleted since would come back.
  if (local.getItem(MOVE_FLAG)) return 0
  const data = parse(pending)
  if (!isMap(data)) return 0
  let moved = 0
  for (const key of [...MAPS, ...LISTS, FOUNDRY]) {
    const merged = mergeMoved(key, parse(data[key]), parse(local.getItem(key)))
    if (merged === undefined) continue
    local.setItem(key, JSON.stringify(merged))
    moved++
  }
  const device = data.wf_push_device
  if (typeof device === 'string' && device.length <= 100) local.setItem(MOVED_PUSH_DEVICE, device)
  local.setItem(MOVE_FLAG, '1')
  return moved
}

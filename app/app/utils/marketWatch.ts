import type { WatchlistEntry } from './userStorage'

type Watchlist = Record<string, WatchlistEntry>

// Replay only the edits made while the sign-in request was in flight. An
// untouched local row must not replace the server's merged version.
export function replayWatchlistEdits(before: Watchlist, current: Watchlist, merged: Watchlist): Watchlist {
  const result = { ...merged }
  for (const key of Object.keys(before)) {
    if (!Object.hasOwn(current, key)) delete result[key]
  }
  for (const [key, entry] of Object.entries(current)) {
    if (JSON.stringify(entry) !== JSON.stringify(before[key])) result[key] = entry
  }
  return result
}

type Conditions = Partial<Pick<WatchlistEntry, 'alertBelow' | 'alertAbove' | 'alertAtl'>>

export function hasAlert(entry: Conditions): boolean {
  return entry.alertBelow != null || entry.alertAbove != null || !!entry.alertAtl
}

// A quantity edit is not an alert. Compare the saved thresholds, including
// the historical-low switch, and ignore delivery flags updated by polling.
export function alertChange(before: Conditions, after: Conditions) {
  if (!hasAlert(before)) return hasAlert(after) ? 'create' : null
  if (!hasAlert(after)) return 'delete'
  if ((before.alertBelow ?? null) !== (after.alertBelow ?? null)
    || (before.alertAbove ?? null) !== (after.alertAbove ?? null)
    || !!before.alertAtl !== !!after.alertAtl) return 'update'
  return null
}

export function marketDestination(item: Pick<WatchlistEntry, 'item_name' | 'url_name'>) {
  if (item.url_name.endsWith('_set')) return '/set/' + item.url_name
  if (item.url_name.endsWith('_relic')) return '/relic/' + item.url_name
  // The home search matches the canonical English name in every locale.
  return '/?q=' + encodeURIComponent(item.item_name)
}

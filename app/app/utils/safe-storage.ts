/**
 * The only access to `localStorage` and `sessionStorage`.
 *
 * CAREFUL: with cookies blocked, Chrome throws a SecurityError on READING `window.localStorage`.
 * One `onMounted` without `try` was enough to make every page show "Something went wrong".
 * Without storage, the site works and only forgets preferences.
 */
type StorageArea = 'localStorage' | 'sessionStorage'

export function readStored(key: string, area: StorageArea = 'localStorage'): string | null {
  try {
    return window[area].getItem(key)
  }
  catch {
    return null
  }
}

/** Saves `value`, or deletes the key if it's `null`. Returns whether it could. */
export function writeStored(key: string, value: string | null, area: StorageArea = 'localStorage'): boolean {
  try {
    if (value === null) window[area].removeItem(key)
    else window[area].setItem(key, value)
    return true
  }
  catch {
    return false
  }
}

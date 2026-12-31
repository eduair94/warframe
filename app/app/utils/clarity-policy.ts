/**
 * Whether Microsoft Clarity may record this page load. Pure and import-free so
 * `node --test` can load it. Documented for visitors on /privacy: keep both in step.
 */

/** European time zones outside the EEA, the UK and Switzerland. */
const EUROPE_WITHOUT_CONSENT_RULE = new Set([
  'Europe/Moscow', 'Europe/Kaliningrad', 'Europe/Samara', 'Europe/Saratov', 'Europe/Ulyanovsk',
  'Europe/Volgograd', 'Europe/Astrakhan', 'Europe/Kirov', 'Europe/Simferopol', 'Europe/Kyiv',
  'Europe/Kiev', 'Europe/Minsk', 'Europe/Chisinau', 'Europe/Istanbul'
])
/** EEA territory whose zone is not named Europe/*. */
const EEA_ELSEWHERE = new Set([
  'Atlantic/Canary', 'Atlantic/Madeira', 'Atlantic/Azores', 'Atlantic/Reykjavik', 'Atlantic/Faroe',
  'Africa/Ceuta', 'Asia/Nicosia', 'Asia/Famagusta', 'Arctic/Longyearbyen', 'America/Cayenne',
  'America/Guadeloupe', 'America/Martinique', 'America/Marigot', 'Indian/Reunion', 'Indian/Mayotte'
])

/** True where recording needs prior consent, and whenever the place is unknown. */
export function needsConsent(timeZone: string | undefined): boolean {
  if (!timeZone || !timeZone.includes('/') || timeZone.startsWith('Etc/')) return true
  if (EEA_ELSEWHERE.has(timeZone)) return true
  return timeZone.startsWith('Europe/') && !EUROPE_WITHOUT_CONSENT_RULE.has(timeZone)
}

export interface ClarityVisit {
  projectId: string
  timeZone?: string
  globalPrivacyControl?: boolean
  automated: boolean
  path: string
  search: string
  referrer?: string
}

// Firebase also accepts a query after '#'. A callback can be inside two
// encoded redirects (link and deep_link_id), with the key itself encoded.
const PRIVATE_PARAMETER = /[?&#](?:magic|oobCode|apiKey|token|access_token|id_token|code)=/i

/** Check the whole address. Do not discard ordinary referrals that wrap a public link. */
export function hasPrivateQuery(address = ''): boolean {
  for (let depth = 0; depth < 3; depth++) {
    if (PRIVATE_PARAMETER.test(address)) return true
    if (!/%[\da-f]{2}/i.test(address)) return false
    // Only ASCII matters here. A malformed escape must not hide a later key.
    address = address.replace(/%([\da-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
  }
  // Keep unusually deep redirects private instead of decoding without a bound.
  return PRIVATE_PARAMETER.test(address) || /%[\da-f]{2}/i.test(address)
}

export function mayRecord(visit: ClarityVisit): boolean {
  if (!/^[a-z\d]{6,32}$/i.test(visit.projectId)) return false
  if (visit.automated || visit.globalPrivacyControl === true) return false
  // E-mail sign-in links carry their one-time code in the URL, which Clarity records.
  if (hasPrivateQuery(visit.search) || hasPrivateQuery(visit.referrer)) return false
  if (/(?:^|\/)account\/?$/i.test(visit.path)) return false
  return !needsConsent(visit.timeZone)
}

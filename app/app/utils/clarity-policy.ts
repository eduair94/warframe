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

/** Both tags can read the current address and the referring document's address. */
export function hasPrivateQuery(address = ''): boolean {
  const start = address.indexOf('?')
  if (start < 0) return false
  const query = new URLSearchParams(address.slice(start + 1).replaceAll('?', '&'))
  for (const [key, value] of query) {
    if (/^(?:magic|oobCode|apiKey|token|code)$/i.test(key)) return true
    // Firebase can wrap an entire sign-in URL inside either of these fields.
    if (/^(?:link|deep_link_id)$/i.test(key) && value.includes('?')) return true
  }
  return false
}

export function mayRecord(visit: ClarityVisit): boolean {
  if (!/^[a-z\d]{6,32}$/i.test(visit.projectId)) return false
  if (visit.automated || visit.globalPrivacyControl === true) return false
  // E-mail sign-in links carry their one-time code in the URL, which Clarity records.
  if (hasPrivateQuery(visit.search) || hasPrivateQuery(visit.referrer)) return false
  if (/(?:^|\/)account\/?$/.test(visit.path)) return false
  return !needsConsent(visit.timeZone)
}

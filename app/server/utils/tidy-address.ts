import { PREFIXED_LOCALES } from '../../app/utils/assistant/site'

/** One slash, then only characters that a Location header may carry as they are. */
const SAFE_ADDRESS = /^\/(?![/\\])[\x21-\x7e]*$/

/** Codes that people and other sites write for a language of ours. */
const LANGUAGE_ALIASES: Record<string, string> = {
  zh: 'zh-hans', 'zh-cn': 'zh-hans', cn: 'zh-hans', 'zh-tw': 'zh-hant', 'zh-hk': 'zh-hant', 'pt-br': 'pt', jp: 'ja', kr: 'ko', ua: 'uk',
}

/** Names that people write for a page of ours, below the language. */
const PAGE_ALIASES: Record<string, string> = {
  missions: 'mission', relics: 'relic', sets: 'set', guide: 'guides', rivens: 'riven-value', price: '', prices: '', market: '',
}

/**
 * The address the visitor meant, when only its form is wrong: slashes repeated at the start (`//circuit`), the
 * language in capitals (`/ZH-HANS/circuit`), which opened the page under the title of the home, or the usual other
 * name of a language or a page (`/zh-cn`, `/missions`). Anything else comes back as it was.
 * CAREFUL: takes the address as the browser sent it, with its escapes. A decoded one can hold a tab, which browsers
 * skip: `//%09/evil.test` would turn into a redirect to another site.
 */
export function tidyAddress(address: string): string {
  const oneSlash = address.replace(/^[/\\]{2,}/, '/')
  const end = oneSlash.search(/[?#]/)
  const path = end < 0 ? oneSlash : oneSlash.slice(0, end)
  const parts = path.split('/')
  const code = (parts[1] ?? '').toLowerCase()
  const language = Object.hasOwn(LANGUAGE_ALIASES, code) ? LANGUAGE_ALIASES[code]! : code
  const hasLanguage = PREFIXED_LOCALES.includes(language)
  if (hasLanguage) parts[1] = language

  const at = hasLanguage ? 2 : 1
  const page = Object.hasOwn(PAGE_ALIASES, parts[at] ?? '') ? PAGE_ALIASES[parts[at]!]! : undefined
  if (page) parts[at] = page
  else if (page === '' && parts.length === at + 1) parts.length = at

  const tidy = (parts.join('/') || '/') + oneSlash.slice(path.length)
  return SAFE_ADDRESS.test(tidy) ? tidy : address
}

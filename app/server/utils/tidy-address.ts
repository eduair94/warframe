import { PREFIXED_LOCALES } from '../../app/utils/assistant/site'

/** One slash, then only characters that a Location header may carry as they are. */
const SAFE_ADDRESS = /^\/(?![/\\])[\x21-\x7e]*$/

/**
 * The address the visitor meant, when only its form is wrong: slashes repeated at the start (`//circuit`), or the
 * language in capitals (`/ZH-HANS/circuit`), which opened the page under the title of the home. Anything else comes
 * back as it was.
 * CAREFUL: takes the address as the browser sent it, with its escapes. A decoded one can hold a tab, which browsers
 * skip: `//%09/evil.test` would turn into a redirect to another site.
 */
export function tidyAddress(address: string): string {
  const oneSlash = address.replace(/^[/\\]{2,}/, '/')
  const language = oneSlash.split(/[/?]/)[1] ?? ''
  const code = language.toLowerCase()
  const tidy = language !== code && PREFIXED_LOCALES.includes(code) ? `/${code}${oneSlash.slice(language.length + 1)}` : oneSlash
  return SAFE_ADDRESS.test(tidy) ? tidy : address
}

import { PREFIXED_LOCALES } from '../../app/utils/assistant/site'

/**
 * The address the visitor meant, when only its form is wrong: slashes repeated at the start (`//circuit`), or the
 * language in capitals (`/ZH-HANS/circuit`), which opened the page under the title of the home. Anything else comes
 * back as it was. The answer starts with exactly one slash, so a redirect to it never leaves the site.
 */
export function tidyAddress(path: string): string {
  const tidy = path.replace(/^[/\\]{2,}/, '/')
  const language = tidy.split('/')[1] ?? ''
  const code = language.toLowerCase()
  return language !== code && PREFIXED_LOCALES.includes(code) ? `/${code}${tidy.slice(language.length + 1)}` : tidy
}

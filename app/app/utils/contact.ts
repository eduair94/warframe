export const CONTACT_MAIL = 'warframe@digitalshopuy.com'

/**
 * For `v-html`. Cloudflare rewrites addresses in the HTML ("Email Address Obfuscation"), which breaks hydration.
 * Its opt-out is a comment, and Vue drops template comments.
 */
export const CONTACT_LINK = `<!--email_off--><a href="mailto:${CONTACT_MAIL}">${CONTACT_MAIL}</a><!--/email_off-->`

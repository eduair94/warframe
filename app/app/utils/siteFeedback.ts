/**
 * The suggestion and bug box. Pure: the form (components/FeedbackDialog.vue), the API (services/siteFeedback.ts) and the
 * tests share these lists and limits.
 */
export const FEEDBACK_KINDS = ['suggestion', 'bug'] as const
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number]

export const MESSAGE_MIN = 10
export const MESSAGE_MAX = 4000
const EMAIL_MAX = 160
const PATH_MAX = 300
/** Faster than this since the form opened is a program. */
export const MIN_FILL_MS = 2000

/** `/any-page#suggestion` opens the form with that kind. */
export function kindFromHash(hash: string | null | undefined): FeedbackKind | null {
  const clean = String(hash ?? '').replace(/^#/, '').toLowerCase()
  return FEEDBACK_KINDS.find((kind) => kind === clean) ?? null
}

const TICKET_PREFIX: Record<FeedbackKind, string> = { suggestion: 'SUG', bug: 'BUG' }
// Crockford base32, without I, L, O and U: the number is read aloud and copied without mistakes.
const TICKET_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

/** `SUG-7K2QD`, from 5 random bytes. */
export function makeTicketId(kind: FeedbackKind, random: Uint8Array): string {
  return `${TICKET_PREFIX[kind]}-${Array.from(random.slice(0, 5), (byte) => TICKET_ALPHABET[byte % 32]).join('')}`
}

/** What the browser sends only when the person leaves the box checked. */
export interface FeedbackTech {
  viewport: string | null
  screen: string | null
  language: string | null
}

export interface FeedbackRecord {
  kind: FeedbackKind
  message: string
  email: string | null
  /** Without `?` and `#`: those carry searches and secrets. */
  path: string
  locale: string
  tech: FeedbackTech | null
}

export type FeedbackError = 'kind' | 'message_short' | 'message_long' | 'email'

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[a-z]{2,}$/i
// Control characters except tab and line feed: they break mail clients.
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u0008\v\f\u000E-\u001F\u007F]/g

const cleanText = (value: unknown): string =>
  typeof value === 'string' ? value.replace(CONTROL_RE, '').replace(/\r\n?/g, '\n').trim() : ''

function matching(value: unknown, pattern: RegExp): string | null {
  const text = cleanText(value).slice(0, 20)
  return pattern.test(text) ? text : null
}

/** Only a path of this site. Anything else becomes `/`. */
export function cleanPath(value: unknown): string {
  const raw = cleanText(value).split(/[?#]/, 1)[0] ?? ''
  return raw.startsWith('/') && !raw.startsWith('//') && !/\s/.test(raw) ? raw.slice(0, PATH_MAX) : '/'
}

export const validEmail = (value: string): boolean => value.length <= EMAIL_MAX && EMAIL_RE.test(value)

/** The record to store, or why the form is refused. */
export function readFeedback(input: Record<string, unknown>): { record: FeedbackRecord } | { error: FeedbackError } {
  const kind = FEEDBACK_KINDS.find((one) => one === input.kind)
  if (!kind) return { error: 'kind' }
  const message = cleanText(input.message)
  if (message.length < MESSAGE_MIN) return { error: 'message_short' }
  if (message.length > MESSAGE_MAX) return { error: 'message_long' }
  const email = cleanText(input.email).toLowerCase()
  if (email && !validEmail(email)) return { error: 'email' }
  const tech = (input.tech && typeof input.tech === 'object' ? input.tech : null) as Record<string, unknown> | null
  return {
    record: {
      kind,
      message,
      email: email || null,
      path: cleanPath(input.path),
      locale: matching(input.locale, /^[a-z]{2}(?:-[a-z]{2,8})?$/i) ?? 'en',
      tech:
        kind === 'bug' && tech
          ? {
              viewport: matching(tech.viewport, /^\d{2,5}x\d{2,5}$/),
              screen: matching(tech.screen, /^\d{2,5}x\d{2,5}$/),
              language: matching(tech.language, /^[a-z]{2,3}(?:-[a-z\d]{2,8}){0,2}$/i),
            }
          : null,
    },
  }
}

/** The hidden field has text, or the form was filled in less than two seconds. */
export function looksAutomated(input: Record<string, unknown>): boolean {
  return !!cleanText(input.website) || !(Number(input.fillMs) >= MIN_FILL_MS)
}

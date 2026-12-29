/**
 * Why there was no answer. The core only carries the code: the interface supplies the text, in the
 * language of the reader (`assistant.fail.*`).
 */
export const FAILURES = [
  'stopped', 'interrupted', 'timeout', 'connection', 'key', 'credit', 'busy', 'model', 'session',
  'popup', 'load', 'long', 'blocked', 'tools', 'rounds', 'failed',
  /** The site asks for an account before it goes on. */
  'account',
] as const
export type FailureCode = typeof FAILURES[number]

export const isFailureCode = (value: unknown): value is FailureCode => FAILURES.includes(value as FailureCode)

export class ChatFailure extends Error {
  constructor(readonly code: FailureCode, readonly detail = '', options?: ErrorOptions) {
    super(detail ? `${code}: ${detail}` : code, options)
    this.name = 'ChatFailure'
  }
}

export const failureOf = (error: unknown): ChatFailure =>
  error instanceof ChatFailure ? error : new ChatFailure('failed', error instanceof Error ? error.message.slice(0, 200) : '', { cause: error })

/** All the words of a Puter error, which comes in several shapes. */
export function wordsOf(error: unknown, depth = 0): string {
  if (typeof error === 'string' || typeof error === 'number') return String(error).toLowerCase()
  if (typeof error !== 'object' || !error || depth > 2) return ''
  const { code, errorCode, status, message, msg, error: inner } = error as Record<string, unknown>
  return [code, errorCode, status, message, msg, inner].map(one => wordsOf(one, depth + 1)).filter(Boolean).join(' ')
}

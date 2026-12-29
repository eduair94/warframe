import { writeStored } from '../safe-storage'
import { ChatFailure, wordsOf } from './failure'
import { type ContentBlock, messageText, type ModelMessage, type ModelTool, parseArgs } from './messages'
import { type Ask, PLACEHOLDER_SIGNATURE } from './providers'

/**
 * The one-button path. The asker signs in with their Puter account and each call comes out of THEIR
 * quota, which is free every month. The site pays nothing and stores no key.
 */
const SCRIPT = 'https://js.puter.com/v2/'

/**
 * The best first. All read images and call tools. `gemini-2.5-flash-lite` is cheaper,
 * but it asked instead of searching (measured on 21-09-2026).
 */
export const PUTER_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gpt-5.6-luna']

export interface PuterUser { username?: string, is_temp?: boolean }
export interface PuterLike {
  auth: {
    isSignedIn: () => boolean
    signIn: (options?: { attempt_temp_user_creation?: boolean }) => Promise<PuterUser>
    getUser: () => Promise<PuterUser>
    signOut: () => void
  }
  ai: {
    chat: (messages: ModelMessage[], testMode: boolean, options: { model: string, tools?: ModelTool[], signal?: AbortSignal }) => Promise<{ message?: ModelMessage }>
  }
}

export function puterFailure(error: unknown): ChatFailure {
  if (error instanceof ChatFailure) return error
  const words = wordsOf(error)
  const code = /insufficient|funds|credit|allowance|usage.?limit|quota|payment|\b402\b/.test(words)
    ? 'credit'
    : /context.?(?:length|window)|too.?(?:long|large|many.?tokens)|maximum.?context/.test(words)
      ? 'long'
      : /too_many|rate.?limit|\b429\b/.test(words)
        ? 'busy'
        : /not.?signed|unauthori[sz]ed|\b401\b|sign.?in|session|reauth|token.?(?:auth|invalid|expired)/.test(words)
          ? 'session'
          // Puter tries several providers. If all fail, another model may work.
          : /upstream|provider|model|not.?found|unsupported|unavailable/.test(words) ? 'model' : 'failed'
  return new ChatFailure(code, words.slice(0, 160), { cause: error })
}

let loading: Promise<PuterLike> | undefined

/** Loads the library only once, and only when someone opens the chat. */
export function loadPuter(): Promise<PuterLike> {
  const scope = window as unknown as { puter?: PuterLike, puter_socket_enabled?: boolean }
  if (scope.puter) return Promise.resolve(scope.puter)
  // Read when the library starts. It is for files, which are not used here.
  scope.puter_socket_enabled = false
  loading ??= new Promise<PuterLike>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = SCRIPT
    script.async = true
    script.onload = () => {
      if (!scope.puter) return reject(new ChatFailure('load'))
      // With no quota, Puter covers the page with a window in English, even if the next model answers.
      // It only opens one at a time: this one stays closed, and the reason is told in the chat.
      document.head.append(document.createElement('usage-limit-dialog'))
      resolve(scope.puter)
    }
    script.onerror = () => {
      script.remove()
      reject(new ChatFailure('load'))
    }
    document.head.append(script)
  })
  loading.catch(() => {
    loading = undefined
  })
  return loading
}

/**
 * Opens the sign-in window. Call it inside the click, with no `await` before it: otherwise the browser
 * blocks it.
 */
export async function enterPuter(puter: PuterLike): Promise<PuterUser> {
  try {
    if (!puter.auth.isSignedIn()) return await puter.auth.signIn({ attempt_temp_user_creation: true })
    return await puter.auth.getUser()
  }
  catch (error) {
    throw new ChatFailure('popup', wordsOf(error).slice(0, 160), { cause: error })
  }
}

/** Also what the library leaves saved: the next person on this device does not get in with that account. */
export function leavePuter(puter: PuterLike | undefined) {
  try {
    puter?.auth.signOut()
  }
  catch { /* was already signed out */ }
  try {
    for (const name of Object.keys(localStorage)) if (name.startsWith('puter.')) writeStored(name, null)
  }
  catch { /* without storage there is nothing to delete */ }
}

/**
 * Puter converts `tool_calls` into its own `tool_use` blocks and loses Gemini's signature along the
 * way. It does keep the `extra_content` of its own block. That is why the model's turns go
 * in THAT shape.
 */
export function forPuter(messages: ModelMessage[], model: string): ModelMessage[] {
  const gemini = /gemini/i.test(model)
  return messages.map((message) => {
    if (message.role !== 'assistant' || !message.tool_calls?.length) return message
    const text = messageText(message)
    const blocks = message.tool_calls.map((call, index): ContentBlock => {
      const signature = call.extra_content?.google?.thought_signature ?? (index === 0 ? PLACEHOLDER_SIGNATURE : undefined)
      return {
        type: 'tool_use',
        id: call.id,
        name: call.function?.name ?? '',
        input: parseArgs(call.function?.arguments),
        ...(gemini && signature ? { extra_content: { google: { thought_signature: signature } } } : {}),
      }
    })
    return { role: 'assistant', content: [...(text ? [{ type: 'text', text }] : []), ...blocks] }
  })
}

export async function askPuter(puter: PuterLike, { model, messages, tools, signal }: Ask): Promise<ModelMessage> {
  try {
    const answer = await puter.ai.chat(forPuter(messages, model), false, { model, signal, ...(tools.length ? { tools } : {}) })
    if (!answer?.message) throw new ChatFailure('blocked')
    return answer.message
  }
  catch (error) {
    throw puterFailure(error)
  }
}

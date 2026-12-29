import { ChatFailure } from './failure'
import type { ModelMessage, ModelTool } from './messages'

/**
 * The providers that answer with the asker's own key. The browser talks to them directly: the
 * key does not pass through our server. All five accept requests from another site (CORS), verified
 * on 26-12-2026.
 */
interface Provider {
  name: string
  /** Where the key is created. */
  keys: string
  /** What it does with what it receives. */
  terms: string
  /** Can be used without paying. */
  free: boolean
  home: string
  /** By its family, never one with a date. */
  model: string
  /** Of all the models on the account, the ones that chat. */
  talks: RegExp
}

export const PROVIDERS = {
  gemini: {
    name: 'Google Gemini',
    keys: 'https://aistudio.google.com/apikey',
    terms: 'https://ai.google.dev/gemini-api/terms',
    free: true,
    home: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-flash-latest',
    talks: /^gemini-(?=.*(?:flash|pro))(?!.*(?:tts|image|live|audio|robotics|omni|computer|embedding))/,
  },
  groq: {
    name: 'Groq',
    keys: 'https://console.groq.com/keys',
    terms: 'https://console.groq.com/docs/your-data',
    free: true,
    home: 'https://api.groq.com/openai/v1',
    model: 'openai/gpt-oss-120b',
    talks: /^(?!.*(?:whisper|guard|tts|orpheus))/,
  },
  openrouter: {
    name: 'OpenRouter',
    keys: 'https://openrouter.ai/settings/keys',
    terms: 'https://openrouter.ai/privacy',
    free: true,
    home: 'https://openrouter.ai/api/v1',
    model: '~openai/gpt-terra-latest',
    talks: /-latest$|^openrouter\/(?:auto|free)$/,
  },
  openai: {
    name: 'OpenAI',
    keys: 'https://platform.openai.com/api-keys',
    terms: 'https://developers.openai.com/api/docs/guides/your-data',
    free: false,
    home: 'https://api.openai.com/v1',
    model: 'gpt-6.1-terra',
    talks: /^gpt-[5-9](?!.*(?:audio|image|realtime|transcribe|tts|search|codex|instruct|cyber|chat|pro\b|\d{4}-\d\d))/,
  },
  claude: {
    name: 'Anthropic Claude',
    keys: 'https://platform.claude.com/settings/keys',
    terms: 'https://privacy.claude.com/',
    free: false,
    home: 'https://api.anthropic.com/v1',
    model: 'claude-haiku-5-5',
    talks: /^claude-/,
  },
} as const satisfies Record<string, Provider>

export type ProviderId = keyof typeof PROVIDERS
export const PROVIDER_IDS = Object.keys(PROVIDERS) as ProviderId[]
export const isProviderId = (value: unknown): value is ProviderId => typeof value === 'string' && Object.hasOwn(PROVIDERS, value)

/** How much each engine reads in one question. */
export interface Budget {
  toolChars: number
  historyChars: number
  /** Only the main tools. */
  short: boolean
  /** The limit the provider requires for the reply. */
  maxTokens?: number
}
const ROOMY: Budget = { toolChars: 24_000, historyChars: 120_000, short: false }
/** Groq's free quota is 8,000 tokens per minute, counting the reply. */
const TIGHT: Budget = { toolChars: 5_000, historyChars: 6_000, short: true, maxTokens: 1_200 }

export const budgetOf = (engine: ProviderId | 'puter'): Budget =>
  engine === 'groq' ? TIGHT : engine === 'claude' ? { ...ROOMY, maxTokens: 4_000 } : ROOMY

/** The reason, based on the status. Never the provider's words: they can repeat what someone wrote. */
export function failureFrom(status: number, body: string): ChatFailure {
  const text = body.slice(0, 4_000).toLowerCase()
  // A free key over its limit for a minute reads "check your billing" too: that one only has to wait.
  const waits = status === 413 || status === 429
  if (status === 402 || /insufficient_quota|insufficient credit|credit balance/.test(text) || (!waits && text.includes('billing'))) return new ChatFailure('credit', String(status))
  if (status === 401 || status === 403 || (status === 400 && /api.?key/.test(text))) return new ChatFailure('key', String(status))
  // Groq answers 413 when the request alone already exceeds the per-minute quota.
  if (status === 413 || /context.?length|maximum context|too many tokens|prompt is too long/.test(text)) return new ChatFailure('long', String(status))
  if (status === 429 || status === 529) return new ChatFailure('busy', String(status))
  if (status === 404 || (status === 400 && /model/.test(text) && /not.?found|not supported|no longer|does not exist|decommission/.test(text))) return new ChatFailure('model', String(status))
  return new ChatFailure('failed', String(status))
}

function headersFor(by: ProviderId, key: string): Record<string, string> {
  return by === 'claude'
    ? { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' }
    : { authorization: `Bearer ${key}` }
}

/** The models the key opens, the recommended one first. Also validates it: an invalid one fails with `key`. */
export async function modelsFor(fetcher: typeof fetch, by: ProviderId, key: string, signal?: AbortSignal): Promise<string[]> {
  const { home, model, talks } = PROVIDERS[by]
  const read = async (path: string) => {
    const response = await fetcher(`${home}${path}`, { headers: headersFor(by, key), signal })
    if (response.status === 400) throw new ChatFailure('key', '400')
    const body = await response.text()
    if (!response.ok) throw failureFrom(response.status, body)
    return JSON.parse(body) as { data?: { id?: unknown }[] }
  }
  // OpenRouter tells anyone its models. Only this address checks the key.
  if (by === 'openrouter') await read('/key')
  const { data } = await read(by === 'claude' ? '/models?limit=100' : '/models')
  const names = (data ?? []).map(({ id }) => String(id ?? '').replace(/^models\//, '')).filter(id => talks.test(id) && id !== model).sort()
  return [model, ...names]
}

export interface Ask { model: string, messages: ModelMessage[], tools: ModelTool[], signal: AbortSignal }

/** From OpenRouter, only the ones that don't keep what they receive for training. */
const EXTRA: Partial<Record<ProviderId, object>> = { openrouter: { provider: { data_collection: 'deny' } } }

export async function askProvider(fetcher: typeof fetch, by: ProviderId, key: string, { model, messages, tools, signal }: Ask): Promise<ModelMessage> {
  const { maxTokens } = budgetOf(by)
  const response = await fetcher(`${PROVIDERS[by].home}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headersFor(by, key) },
    body: JSON.stringify({
      model,
      messages: signed(messages, by === 'gemini'),
      ...(tools.length ? { tools } : {}),
      ...(maxTokens ? { max_tokens: maxTokens } : {}),
      ...EXTRA[by],
    }),
    signal,
  })
  const body = await response.text()
  if (!response.ok) throw failureFrom(response.status, body)
  const { choices } = JSON.parse(body) as { choices?: { message?: ModelMessage, finish_reason?: string }[] }
  const message = choices?.[0]?.message
  if (!message) throw new ChatFailure('blocked', choices?.[0]?.finish_reason ?? '')
  return message
}

/**
 * Gemini 3 rejects a tool call without its signature. When the signature was lost (another session,
 * another model) it accepts this value, which Google documents for that case.
 */
export const PLACEHOLDER_SIGNATURE = 'skip_thought_signature_validator'

/** The calls with their signature for Gemini and without it for the rest, which reject a field they don't know. */
export function signed(messages: ModelMessage[], gemini: boolean): ModelMessage[] {
  return messages.map((message) => {
    if (!message.tool_calls?.length) return message
    return {
      ...message,
      tool_calls: message.tool_calls.map(({ extra_content: extra, ...call }, index) => {
        const signature = extra?.google?.thought_signature ?? (index === 0 ? PLACEHOLDER_SIGNATURE : undefined)
        return { ...call, type: 'function' as const, ...(gemini && signature ? { extra_content: { google: { thought_signature: signature } } } : {}) }
      }),
    }
  })
}

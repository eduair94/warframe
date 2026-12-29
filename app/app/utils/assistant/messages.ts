/**
 * The conversation with a model, in Chat Completions format. Puter and the five providers
 * speak it, and it is what gets saved: a chat started with one continues with another.
 */
export interface ToolCall {
  id: string
  type?: 'function'
  function: { name: string, arguments: string }
  /** Gemini signs what it thought and asks for the signature back. */
  extra_content?: { google?: { thought_signature?: string } }
}

export interface ContentBlock {
  type?: string
  text?: string
  image_url?: { url: string }
  id?: string
  name?: string
  input?: Record<string, unknown>
  extra_content?: ToolCall['extra_content']
}

export interface ModelMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content?: string | null | ContentBlock[]
  tool_calls?: ToolCall[]
  tool_call_id?: string
}

export interface ModelTool {
  type: 'function'
  function: { name: string, description: string, parameters: Record<string, unknown> }
}

export function messageText(message: ModelMessage | undefined): string {
  const content = message?.content
  if (typeof content === 'string') return content.trim()
  return Array.isArray(content) ? content.map(part => part.text ?? '').join('').trim() : ''
}

/** What the asker sends: text, or text and images (`data:` addresses). */
export function userMessage(text: string, images: string[] = []): ModelMessage {
  if (!images.length) return { role: 'user', content: text }
  return {
    role: 'user',
    content: [...(text ? [{ type: 'text', text }] : []), ...images.map(url => ({ type: 'image_url', image_url: { url } }))],
  }
}

/** The arguments the model wrote. Anything that isn't an object counts as none. */
export function parseArgs(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw as Record<string, unknown>
  try {
    const value = JSON.parse(String(raw || '{}'))
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  }
  catch {
    return {}
  }
}

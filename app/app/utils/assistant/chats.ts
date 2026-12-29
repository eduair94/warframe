/**
 * A saved conversation: its shape, its limits and how two copies become one.
 * The browser (`chat-db.ts`) and the API (`services/account/Chats.ts`, which imports this file) use
 * these same functions: neither writes what the other can't read. Pure: no Vue, no DOM, no database.
 */
import type { ChatBlock } from './cards'
import { type FailureCode, isFailureCode } from './failure'
import type { ModelMessage, ToolCall } from './messages'

export const CHAT_VERSION = 1

/** A question and its answer. It's the unit used to merge two copies. */
export interface ChatTurn {
  id: string
  /** '' when they only sent images. */
  question: string
  images?: ChatImage[]
  askedAt: number
  /** Last change to the turn. Between two copies the newer one wins. */
  at: number
  unanswered?: FailureCode
  answer?: ChatAnswer
}

/** The chat only names the image. The bytes go separately (`images.ts`). */
export interface ChatImage {
  id: string
  width: number
  height: number
}

export interface ChatAnswer {
  text: string
  /** When the site was read: the amounts on the cards are from that moment. */
  at: number
  /** `engine:model`. Only the same one gets its thinking signatures back. */
  model: string
  blocks?: ChatBlock[]
  followUps?: string[]
  families?: string[]
  /** The model's side: calls and results (`history.ts`). */
  trace?: ModelMessage[]
}

export interface AssistantChat {
  v: typeof CHAT_VERSION
  id: string
  title: string
  /** 0 while the title is the first question. */
  renamedAt: number
  createdAt: number
  updatedAt: number
  turns: ChatTurn[]
}

export type ChatSummary = Pick<
  AssistantChat,
  'id' | 'title' | 'renamedAt' | 'createdAt' | 'updatedAt'
>

/**
 * The limits, the same in the browser and in the account. A turn with cards weighs 10 to 40 KB:
 * half a megabyte is dozens of answers, and fifty chats fit in what a browser gives.
 */
export const MAX_CHATS = 50
export const MAX_CHAT_BYTES = 500_000
export const MAX_TURNS = 200
export const MAX_TURN_IMAGES = 3
export const CHAT_MAX_AGE_MS = 180 * 86_400_000
/** Older turns keep text and cards. The model reads them as question and answer. */
export const TRACED_TURNS = 6

export const TITLE_MAX = 80
const QUESTION_MAX = 8_000
const ANSWER_MAX = 40_000
const TOOL_TEXT_MAX = 24_000

/** Two devices almost never mark the same second. */
const CLOCK_SLACK_MS = 10 * 60_000

const ID = /^[a-z0-9-]{8,64}$/i
export const isChatId = (value: unknown): value is string =>
  typeof value === 'string' && ID.test(value)

export function newChatId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

export function blankChat(now: number, id = newChatId()): AssistantChat {
  return { v: CHAT_VERSION, id, title: '', renamedAt: 0, createdAt: now, updatedAt: now, turns: [] }
}

const oneLine = (text: string) =>
  text
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()

export const cleanTitle = (raw: unknown): string =>
  typeof raw === 'string' ? oneLine(raw).slice(0, TITLE_MAX).trim() : ''

/** The first question, cut at a word. Naming it doesn't spend a model call. */
export function titleFrom(question: string): string {
  const text = oneLine(question)
  if (text.length <= 60) return text
  const cut = text.slice(0, 60)
  const space = cut.lastIndexOf(' ')
  return `${(space > 30 ? cut.slice(0, space) : cut).replace(/[\s,;:.¿¡(-]+$/, '')}…`
}

export const summaryOf = ({
  id,
  title,
  renamedAt,
  createdAt,
  updatedAt,
}: ChatSummary): ChatSummary => ({ id, title, renamedAt, createdAt, updatedAt })

/** Newest activity first. The id breaks ties: two devices show the same order. */
export const byActivity = (a: ChatSummary, b: ChatSummary) =>
  b.updatedAt - a.updatedAt || (a.id < b.id ? -1 : 1)

export const isExpired = (chat: { updatedAt: number }, now: number) =>
  now - chat.updatedAt > CHAT_MAX_AGE_MS

const text = (value: unknown, max: number): string =>
  typeof value === 'string' ? value.slice(0, max) : ''
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const record = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined

const LINK_FIELDS = new Set(['url', 'moreUrl'])
const FORBIDDEN_FIELDS = new Set(['__proto__', 'constructor', 'prototype'])

/** Only plain data: bounded, with common names and links that open a page. */
function plain(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return value.slice(0, 2_000)
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value === 'boolean' || value === null) return value
  if (depth > 6) return null
  if (Array.isArray(value)) return value.slice(0, 400).map(item => plain(item, depth + 1))
  const source = record(value)
  if (!source) return null
  const out: Record<string, unknown> = {}
  for (const [name, item] of Object.entries(source)) {
    if (!/^\w{1,40}$/.test(name) || FORBIDDEN_FIELDS.has(name) || item === undefined) continue
    if (LINK_FIELDS.has(name) && !/^(?:https?:\/)?\//i.test(String(item))) continue
    out[name] = plain(item, depth + 1)
  }
  return out
}

/** The list each block draws. Without it the component has nothing to loop over. */
const BLOCK_LIST: Record<ChatBlock['kind'], string> = {
  cards: 'cards',
  series: 'points',
}

function readBlock(raw: unknown): ChatBlock[] {
  const block = record(plain(raw))
  if (!block || !Object.hasOwn(BLOCK_LIST, String(block.kind))) return []
  const field = BLOCK_LIST[block.kind as ChatBlock['kind']]
  const items = list(block[field]).filter(record)
  if (!items.length) return []
  block[field] = items
  return [block as unknown as ChatBlock]
}

function readToolCall(raw: unknown): ToolCall[] {
  const call = record(raw)
  const fn = record(call?.function)
  const id = text(call?.id, 200)
  const name = text(fn?.name, 100)
  if (!id || !name) return []
  return [{ id, type: 'function', function: { name, arguments: text(fn?.arguments, 8_000) } }]
}

/**
 * The model's side, or nothing. A provider answers 400 to a call without its result: a damaged
 * trace is dropped and the turn travels as question and answer. Signatures aren't saved.
 */
export function readTrace(raw: unknown): ModelMessage[] | undefined {
  const messages: ModelMessage[] = []
  let open = new Set<string>()
  for (const item of list(raw).slice(0, 80)) {
    const message = record(item)
    if (message?.role === 'assistant' && !open.size) {
      const calls = list(message.tool_calls).slice(0, 20).flatMap(readToolCall)
      open = new Set(calls.map(call => call.id))
      if (open.size !== list(message.tool_calls).length) return undefined
      messages.push({
        role: 'assistant',
        content: text(message.content, ANSWER_MAX) || null,
        ...(calls.length ? { tool_calls: calls } : {}),
      })
    }
    else if (message?.role === 'tool' && open.delete(String(message.tool_call_id))) {
      messages.push({
        role: 'tool',
        tool_call_id: String(message.tool_call_id),
        content: text(message.content, TOOL_TEXT_MAX),
      })
    }
    else return undefined
  }
  return messages.length && !open.size ? messages : undefined
}

function readAnswer(raw: unknown, time: (value: unknown) => number): ChatAnswer | undefined {
  const answer = record(raw)
  const said = text(answer?.text, ANSWER_MAX)
  if (!answer || !said) return undefined
  const blocks = list(answer.blocks).slice(0, 12).flatMap(readBlock)
  const followUps = list(answer.followUps)
    .slice(0, 6)
    .map(q => text(q, 300))
    .filter(Boolean)
  const families = list(answer.families)
    .slice(0, 12)
    .map(f => text(f, 40)).filter(Boolean)
  const trace = readTrace(answer.trace)
  return {
    text: said,
    at: time(answer.at),
    model: text(answer.model, 100),
    ...(blocks.length ? { blocks } : {}),
    ...(followUps.length ? { followUps } : {}),
    ...(families.length ? { families } : {}),
    ...(trace ? { trace } : {}),
  }
}

function readImages(raw: unknown): ChatImage[] {
  const side = (value: unknown) => Math.min(Math.max(Math.round(Number(value)) || 1, 1), 10_000)
  const images = new Map<string, ChatImage>()
  for (const item of list(raw)) {
    const image = record(item)
    if (image && isChatId(image.id))
      images.set(image.id, {
        id: image.id,
        width: side(image.width),
        height: side(image.height),
      })
  }
  return [...images.values()].slice(0, MAX_TURN_IMAGES)
}

/** A chat from data with no guarantees, within each limit. `null` if it isn't one. */
export function readChat(raw: unknown, now: number): AssistantChat | null {
  const source = record(raw)
  if (!source || source.v !== CHAT_VERSION || !isChatId(source.id)) return null
  /** A clock years ahead can't leave a chat at the top of everything forever. */
  const time = (value: unknown) =>
    typeof value === 'number' && value > 0 && Number.isFinite(value)
      ? Math.min(Math.round(value), now + CLOCK_SLACK_MS)
      : 0
  const turns = new Map<string, ChatTurn>()
  for (const item of list(source.turns).slice(-MAX_TURNS)) {
    const turn = record(item)
    const question = text(turn?.question, QUESTION_MAX).trim()
    const images = readImages(turn?.images)
    if (!turn || !isChatId(turn.id) || (!question && !images.length)) continue
    const answer = readAnswer(turn.answer, time)
    turns.set(turn.id, {
      id: turn.id,
      question,
      ...(images.length ? { images } : {}),
      askedAt: time(turn.askedAt),
      at: time(turn.at),
      ...(answer ? { answer } : { unanswered: isFailureCode(turn.unanswered) ? turn.unanswered : 'interrupted' }),
    })
  }
  if (!turns.size) return null
  const ordered = [...turns.values()].sort(byAsked)
  const updatedAt = time(source.updatedAt) || Math.max(...ordered.map(turn => turn.at))
  return fitChat({
    v: CHAT_VERSION,
    id: source.id,
    title: cleanTitle(source.title) || titleFrom(ordered[0]!.question),
    renamedAt: time(source.renamedAt),
    createdAt: time(source.createdAt) || updatedAt,
    updatedAt,
    turns: ordered,
  })
}

const byAsked = (a: ChatTurn, b: ChatTurn) => a.askedAt - b.askedAt || (a.id < b.id ? -1 : 1)

const encoder = new TextEncoder()
export const jsonBytes = (value: unknown): number => encoder.encode(JSON.stringify(value)).length

/**
 * Shrinks a chat to its limit and loses what hurts least first: the model's notes, then the
 * cards of old answers, the last one's notes and only at the very end the old turns.
 */
export function fitChat(chat: AssistantChat, maxBytes = MAX_CHAT_BYTES): AssistantChat {
  const turns = chat.turns.slice(-MAX_TURNS).map((turn, index, all) => {
    if (!turn.answer?.trace || index >= all.length - TRACED_TURNS) return turn
    return { ...turn, answer: { ...turn.answer, trace: undefined } }
  })
  const sizes = turns.map(jsonBytes)
  let total = jsonBytes({ ...chat, turns: [] }) + sizes.reduce((sum, size) => sum + size + 1, 0)
  const lighten = (index: number, turn: ChatTurn) => {
    const size = jsonBytes(turn)
    total += size - sizes[index]!
    sizes[index] = size
    turns[index] = turn
  }
  const older = turns.length - 1
  for (const [field, count] of [['trace', older], ['blocks', older], ['trace', turns.length]] as const)
    for (let i = 0; i < count && total > maxBytes; i++) {
      const turn = turns[i]!
      if (turn.answer?.[field])
        lighten(i, { ...turn, answer: { ...turn.answer, [field]: undefined } })
    }
  let first = 0
  while (total > maxBytes && first < turns.length - 1) total -= sizes[first++]! + 1
  return { ...chat, turns: turns.slice(first) }
}

const newestTurn = (a: ChatTurn, b: ChatTurn) => {
  if (a.at !== b.at) return a.at > b.at ? a : b
  return b.answer && !a.answer ? b : a
}

/**
 * Two copies of a chat (another tab, another device) as one, in whatever order they arrive.
 * All the turns from both remain, and the latest name.
 */
export function mergeChats(a: AssistantChat, b: AssistantChat): AssistantChat {
  const turns = new Map(a.turns.map(turn => [turn.id, turn]))
  for (const turn of b.turns) {
    const mine = turns.get(turn.id)
    turns.set(turn.id, mine ? newestTurn(mine, turn) : turn)
  }
  const named = b.renamedAt > a.renamedAt ? b : a
  return fitChat({
    v: CHAT_VERSION,
    id: a.id,
    title: named.title || a.title || b.title,
    renamedAt: named.renamedAt,
    createdAt: Math.min(a.createdAt, b.createdAt),
    updatedAt: Math.max(a.updatedAt, b.updatedAt),
    turns: [...turns.values()].sort(byAsked),
  })
}

/** Whether `a` already has everything in `b`: there's nothing to send back. */
export function sameChat(a: AssistantChat, b: AssistantChat): boolean {
  return (
    a.title === b.title
    && a.renamedAt === b.renamedAt
    && a.updatedAt === b.updatedAt
    && a.turns.length === b.turns.length
    && a.turns.every((turn, i) => {
      const other = b.turns[i]!
      return turn.id === other.id && turn.at === other.at && !turn.answer === !other.answer
    })
  )
}

/** The chat as it's saved: without signatures, and with the turn in progress marked as cut off. */
export function toStored(chat: AssistantChat, now: number): AssistantChat | null {
  return readChat(JSON.parse(JSON.stringify(chat)), now)
}

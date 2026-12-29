import type { ChatTurn } from './chats'
import { askedText } from './images'
import { type ModelMessage, userMessage } from './messages'

/** What an image costs, in text characters: about 1,500 tokens. */
const IMAGE_CHARS = 6_000

const chars = (messages: ModelMessage[]) =>
  JSON.stringify(messages, (name, value) => name === 'image_url' ? 'x'.repeat(IMAGE_CHARS) : value).length

/** The model's side of a turn, ending in what the person read. */
function traceOf({ answer }: ChatTurn, model: string): ModelMessage[] {
  if (!answer?.trace?.length) return [{ role: 'assistant', content: answer?.text ?? '' }]
  // A thought signature is only useful to the model that wrote it.
  const trace = answer.model === model
    ? answer.trace
    : answer.trace.map(message => message.tool_calls
        ? { ...message, tool_calls: message.tool_calls.map(({ extra_content: _, ...call }) => call) }
        : message)
  const last = trace.at(-1)!
  return last.role === 'assistant' && !last.tool_calls ? trace : [...trace, { role: 'assistant', content: answer.text }]
}

/**
 * The answered turns, oldest first. The latest ones go whole. Older ones go as question and
 * answer, without the results, and past the limit they don't go. An unanswered question is
 * skipped: two questions in a row confuse the model.
 */
export function modelHistory(turns: ChatTurn[], model: string, limit: number, pictures: ReadonlyMap<string, string> = new Map()): ModelMessage[] {
  const groups: ModelMessage[][] = []
  let used = 0
  for (const turn of [...turns].reverse()) {
    if (!turn.answer) continue
    const sent = (turn.images ?? []).flatMap(image => pictures.get(image.id) ?? [])
    const question = userMessage(askedText(turn, sent.length), sent)
    let group = [question, ...traceOf(turn, model)]
    // Two thirds of the space for whole turns. The rest, for what was said before.
    if (used + chars(group) > (limit * 2) / 3) group = [question, { role: 'assistant', content: turn.answer.text }]
    used += chars(group)
    if (used > limit) break
    groups.unshift(group)
  }
  return groups.flat()
}

/** Prices move all day: anything read longer ago than this is read again. */
const STALE_MS = 2 * 60 * 60_000

/** Tells the model that what it read before is now old. '' while still good. */
export function staleNote(turns: ChatTurn[], now: number): string {
  const read = turns.findLast(turn => turn.answer?.trace)?.answer?.at
  if (!read || now - read < STALE_MS) return ''
  return `This conversation continues from before. The earlier results were read at ${new Date(read).toISOString().slice(0, 16)}Z. Look the data up again if the question depends on it.`
}

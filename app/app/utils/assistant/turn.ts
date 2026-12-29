import { ChatFailure, type FailureCode, failureOf } from './failure'
import { type CallGuard, isConnectionError, unguarded } from './guard'
import type { ToolAnswer } from './mcp'
import { messageText, type ModelMessage, type ModelTool, parseArgs } from './messages'
import type { Ask } from './providers'

/** A broad question chains search, detail and sum. Ten rounds are enough and set a ceiling. */
export const MAX_ROUNDS = 10
const ENDS_TURN: FailureCode[] = ['stopped', 'interrupted', 'account']

export interface TurnOptions {
  ask: (request: Ask) => Promise<ModelMessage>
  /** The possible models, the best first. The ones that are gone are removed from this same list. */
  models: string[]
  system: string
  history: ModelMessage[]
  question: ModelMessage
  tools: ModelTool[]
  callTool: (name: string, args: Record<string, unknown>) => Promise<ToolAnswer>
  guard?: CallGuard
  maxRounds?: number
}

export interface TurnResult {
  text: string
  model: string
  /** The model's side: its calls, the results and the reply. */
  trace: ModelMessage[]
  /** It ran out of rounds before finishing. */
  cut: boolean
}

/** Asks the first model, and the next one if that one is not there. */
async function askOne({ ask, models, tools, guard = unguarded }: TurnOptions, messages: ModelMessage[], mayLook: boolean) {
  for (;;) {
    const model = models[0]
    if (!model) throw new ChatFailure('model')
    try {
      const message = await guard(signal => ask({ model, messages, tools: mayLook ? tools : [], signal }))
      return { message, model }
    }
    catch (error) {
      // Passed through as is: `guardCall` recognizes it by its shape and decides whether to retry.
      if (isConnectionError(error)) throw new ChatFailure('connection', '', { cause: error })
      const failure = failureOf(error)
      // The one that did not answer in time goes last: "Retry" asks another one.
      if (failure.code === 'timeout' && models.length > 1) models.push(models.shift()!)
      if (failure.code !== 'model' || models.length === 1) throw failure
      models.shift()
    }
  }
}

/** One question: the model requests tools, they run, it reads the results and answers. Same in all engines. */
export async function runTurn(options: TurnOptions): Promise<TurnResult> {
  const { system, history, question, callTool, maxRounds = MAX_ROUNDS } = options
  const before: ModelMessage[] = [{ role: 'system', content: system }, ...history, question]
  const trace: ModelMessage[] = []

  for (let round = 0; ; round++) {
    const last = round >= maxRounds
    const closing: ModelMessage[] = last ? [{ role: 'user', content: 'Answer now with what you already found. Do not look up anything else.' }] : []
    const { message, model } = await askOne(options, [...before, ...trace, ...closing], !last)
    const calls = last ? [] : (message.tool_calls ?? []).filter(call => call?.id && call.function?.name)
    const text = messageText(message)
    if (!calls.length) {
      if (!text) throw new ChatFailure(last ? 'rounds' : 'blocked')
      trace.push({ role: 'assistant', content: text })
      return { text, model, trace, cut: last }
    }
    trace.push({ role: 'assistant', content: text || null, tool_calls: calls })
    // At once: the reads don't depend on each other. The results go in the order they were requested.
    const answers = await Promise.all(calls.map(async (call) => {
      try {
        return await callTool(call.function.name, parseArgs(call.function.arguments))
      }
      catch (error) {
        const failure = failureOf(error)
        // A tool that failed is reported to the model. A stopped turn has ended, and so has one that needs an account.
        if (ENDS_TURN.includes(failure.code)) throw failure
        return { text: failure.message, isError: true }
      }
    }))
    calls.forEach((call, index) => {
      const { text: output, isError } = answers[index]!
      trace.push({ role: 'tool', tool_call_id: call.id, content: isError ? `Error: ${output}` : output })
    })
  }
}

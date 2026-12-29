import { reactive, type Ref } from 'vue'
import { readStored, writeStored } from '../safe-storage'
import { ChatFailure, failureOf } from './failure'
import { CONNECT_TIMEOUT_MS, guardCall, type PageLife, SIGN_IN_TIMEOUT_MS } from './guard'
import { createMcpClient, type McpTool, toModelTools } from './mcp'
import type { ModelTool } from './messages'
import { type Ask, askProvider, budgetOf, isProviderId, modelsFor, type ProviderId } from './providers'
import { askPuter, enterPuter, leavePuter, loadPuter, PUTER_MODELS, type PuterLike } from './puter'
import { ASSISTANT } from './site'

/** What answers are made with: the asker's Puter account, or their key from a provider. */
export type EngineId = ProviderId | 'puter'

export interface ChatStep { id: number, family: string, detail: string, state: 'running' | 'done' | 'error' }

const KEY = `${ASSISTANT.storage}:assistant:key`
const MODEL = (engine: EngineId) => `${ASSISTANT.storage}:assistant:model:${engine}`
/** If the chosen one isn't there, two more are tried. */
const FALLBACKS = 2

// `window.fetch` fails if it's called with another object as `this`.
const browserFetch: typeof fetch = (input, init) => fetch(input, init)

function storedKey(): { by: ProviderId, key: string } | undefined {
  try {
    const { by, key } = JSON.parse(readStored(KEY) ?? '{}')
    return isProviderId(by) && typeof key === 'string' && key ? { by, key } : undefined
  }
  catch {
    return undefined
  }
}

export interface EngineOptions {
  page: PageLife
  /** The site's own server. Its `fetch` signs the request; the one for a model provider never does. */
  mcp: { url: string, fetch: typeof fetch }
}

export function createEngine({ page, mcp: { url, fetch: siteFetch } }: EngineOptions) {
  const mcp = createMcpClient(siteFetch, url, `${ASSISTANT.storage}-assistant`)
  const state = reactive({
    /** The connected engine, or empty. */
    id: '' as EngineId | '',
    connecting: '' as '' | 'puter' | 'key',
    /** The Puter account. Empty on a temporary account. */
    person: '',
    model: '',
    models: [] as string[],
  })
  let puter: PuterLike | undefined
  let apiKey = ''
  let order: string[] = []
  let instructions = ''
  let tools: McpTool[] = []

  async function loadTools() {
    if (tools.length) return
    const opened = await guardCall(signal => mcp.open(signal), { timeoutMs: CONNECT_TIMEOUT_MS, page }).catch((error) => {
      throw new ChatFailure('tools', failureOf(error).message, { cause: error })
    })
    instructions = opened.instructions
    tools = opened.tools
  }

  function pickModel(model: string) {
    if (!state.id || !state.models.includes(model)) return
    state.model = model
    order = [model, ...state.models.filter(one => one !== model).slice(0, FALLBACKS)]
    writeStored(MODEL(state.id), model === state.models[0] ? null : model)
  }

  function connected(id: EngineId, models: string[]) {
    state.models = models
    state.id = id
    const chosen = readStored(MODEL(id))
    pickModel(chosen && models.includes(chosen) ? chosen : models[0]!)
  }

  async function connectPuter() {
    state.connecting = 'puter'
    try {
      const client = puter ??= await guardCall(loadPuter, { timeoutMs: CONNECT_TIMEOUT_MS })
      const user = await guardCall(() => enterPuter(client), { timeoutMs: client.auth.isSignedIn() ? CONNECT_TIMEOUT_MS : SIGN_IN_TIMEOUT_MS })
        .catch((error) => { throw new ChatFailure('popup', failureOf(error).message, { cause: error }) })
      state.person = user?.is_temp ? '' : user?.username ?? ''
      await loadTools()
      connected('puter', PUTER_MODELS)
    }
    finally {
      state.connecting = ''
    }
  }

  async function connectKey(by: ProviderId, key: string, keep: boolean) {
    state.connecting = 'key'
    try {
      const [models] = await Promise.all([
        guardCall(signal => modelsFor(browserFetch, by, key, signal), { timeoutMs: CONNECT_TIMEOUT_MS }),
        loadTools(),
      ])
      apiKey = key
      state.person = ''
      if (keep) writeStored(KEY, JSON.stringify({ by, key }))
      connected(by, models)
    }
    catch (error) {
      // A saved key that no longer works would fail on every visit. A network outage wouldn't.
      if (failureOf(error).code === 'key' && storedKey()?.key === key) writeStored(KEY, null)
      throw error
    }
    finally {
      state.connecting = ''
    }
  }

  /** On open: the saved key, or the Puter session that's still alive. Loads Puter so the click opens its window. */
  async function resume() {
    const stored = storedKey()
    if (stored) return connectKey(stored.by, stored.key, false)
    // If it doesn't load, the button retries and shows the reason.
    puter = await loadPuter().catch(() => undefined)
    if (puter?.auth.isSignedIn() && !state.id && !state.connecting) await connectPuter()
  }

  function leave() {
    if (state.id === 'puter') leavePuter(puter)
    else writeStored(KEY, null)
    apiKey = ''
    Object.assign(state, { id: '', person: '', model: '', models: [] })
    forgetTools()
  }

  /** Which tools there are depends on the session of the site: the next question reads them again. */
  function forgetTools() {
    tools = []
  }

  function ask(request: Ask) {
    if (state.id === 'puter' && puter) return askPuter(puter, request)
    if (!state.id || state.id === 'puter') throw new ChatFailure('session')
    return askProvider(browserFetch, state.id, apiKey, request)
  }

  let lastStep = 0
  /** One line for each search in the turn. It's found by its number: Vue returns another object. */
  function trackStep(steps: Ref<ChatStep[]>, family: string, detail: string): (to: ChatStep['state']) => void {
    const id = ++lastStep
    steps.value = [...steps.value, { id, family, detail, state: 'running' }]
    return (to) => {
      steps.value = steps.value.map(step => step.id === id ? { ...step, state: to } : step)
    }
  }

  return {
    state, connectPuter, connectKey, resume, leave, pickModel, ask, trackStep, forgetTools,
    /** Before a question: the tools, if they are not here yet. */
    prepare: loadTools,
    callTool: mcp.call,
    budget: () => budgetOf(state.id || 'puter'),
    instructions: () => instructions,
    tools: (): ModelTool[] => toModelTools(tools, budgetOf(state.id || 'puter').short),
    /** The turn's working list. The loop removes the model that isn't there from here. */
    order: () => order,
    answered(model: string) {
      state.model = model
    },
  }
}

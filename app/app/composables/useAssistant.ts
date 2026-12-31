import { computed, effectScope, reactive, ref, shallowRef, watch } from 'vue'
import { toolFromPath, trackEvent } from '~/composables/useAnalytics'
import { useAuthStore } from '~/stores/auth'
import { blocksFor, type ToolOutput } from '~/utils/assistant/cards'
import { openChatStore } from '~/utils/assistant/chat-db'
import { type AssistantChats, type ChatApi, type ChatHome, createAssistantChats } from '~/utils/assistant/chat-sync'
import { type AssistantChat, blankChat, type ChatSummary, type ChatTurn, newChatId, titleFrom } from '~/utils/assistant/chats'
import { type ChatStep, createEngine, type EngineId } from '~/utils/assistant/engine'
import { ChatFailure, type FailureCode, failureOf } from '~/utils/assistant/failure'
import { browserPageLife, guardCall, MODEL_TIMEOUT_MS, TOOL_TIMEOUT_MS } from '~/utils/assistant/guard'
import { modelHistory, staleNote } from '~/utils/assistant/history'
import { askedText, type ChatPicture, imagesToResend } from '~/utils/assistant/images'
import { plainText } from '~/utils/assistant/markdown'
import { asksForAccount } from '~/utils/assistant/mcp'
import { userMessage } from '~/utils/assistant/messages'
import { ASSISTANT, familyOf, followUpKeys, PENDING_KEY, PUBLIC_SITE, stepDetail, systemPrompt, withoutLocale } from '~/utils/assistant/site'
import { createTrial, type Missing, missingFor } from '~/utils/assistant/trial'
import { runTurn } from '~/utils/assistant/turn'
import { readStored, writeStored } from '~/utils/safe-storage'

/**
 * The assistant: one conversation in progress for the whole site.
 *
 * The bubble and `/assistant` show the same state. Going from one to the other does not cut an answer, and
 * neither does navigating. It lives only in the browser and is made the first time somebody opens it.
 */
export type AssistantProblem = FailureCode | 'open' | 'noRoom'

/** On open, the chat of today goes on where it was. */
const RESUME_WITHIN_MS = 12 * 60 * 60_000
/** Coming back to the tab asks the account, but not on every change. */
const SYNC_EVERY_MS = 30_000
/** The sign-in library may never answer. Then the visitor is a visitor. */
const AUTH_WAIT_MS = 8_000
const OPEN_KEY = `${ASSISTANT.storage}:assistant:open`
const SYNC_KEY = `${ASSISTANT.storage}:assistant:sync`
const TRIAL_KEY = `${ASSISTANT.storage}:assistant:trial`

interface Question { text: string, id: string }

/** The addresses this site has: the published one and the one in the address bar. */
export const assistantSites = (): string[] =>
  [...new Set([PUBLIC_SITE, useSiteOrigin(), window.location.origin])].filter(Boolean)

/** The chats of the account, on the API host. `token` is asked again on every call: it lasts one hour. */
function accountApi(base: string, token: () => Promise<string>): ChatApi {
  type Options = { method?: 'PUT' | 'DELETE', body?: object }
  async function request<T>(bearer: string, owner: string, path: string, options: Options): Promise<T> {
    if (!bearer) throw Object.assign(new Error('signed out'), { statusCode: 401 })
    const answer = await $fetch<{ data?: T }>(`${base}${ASSISTANT.account}${path}`, {
      ...options,
      headers: { 'authorization': `Bearer ${bearer}`, 'x-chat-owner': owner },
      timeout: 20_000,
    })
    return (answer?.data ?? answer) as T
  }
  const call = async <T>(owner: string, path = '', options: Options = {}) =>
    request<T>(await token(), owner, path, options)
  const missing = (error: { statusCode?: number }) => {
    if (error?.statusCode === 404) return null
    throw error
  }
  return {
    list: owner => call(owner),
    get: (owner, id) => call<{ chat: unknown, rev: number }>(owner, `/${id}`).catch(missing),
    put: (owner, chat) => call(owner, `/${chat.id}`, { method: 'PUT', body: chat }),
    remove: (owner, id) => call(owner, `/${id}`, { method: 'DELETE' }),
    clear: async (owner, canSend) => {
      const bearer = await token()
      if (!canSend()) return false
      await request(bearer, owner, '', { method: 'DELETE' })
      return true
    },
    image: (owner, id) => call<string>(owner, `/images/${id}`).catch(missing),
    putImage: (owner, id, data) => call(owner, `/images/${id}`, { method: 'PUT', body: { data } }),
  }
}

function createAssistant() {
  const { $i18n } = useNuxtApp()
  const t = $i18n.t as (key: string, params?: Record<string, unknown>) => string
  const locale = () => String($i18n.locale.value)
  const router = useRouter()
  const auth = useAuthStore()
  const api = useApiBase()
  const sites = assistantSites()
  const page = browserPageLife()
  /** Only how it is used. CAREFUL: never a question, an answer, a name or a key. */
  const track = (name: string, params: Record<string, string | number> = {}) =>
    trackEvent(name, { tool: toolFromPath(router.currentRoute.value.path), ...params })

  // ── Who asks ──

  auth.detect()
  void auth.init()
  const signedIn = computed(() => auth.signedIn)
  const uid = computed(() => auth.profile?.uid ?? '')
  const authReady = () => auth.ready
    ? Promise.resolve()
    : new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer)
          stopWatching()
          resolve()
        }
        const timer = setTimeout(done, AUTH_WAIT_MS)
        const stopWatching = watch(() => auth.ready, done)
      })
  async function token() {
    await authReady()
    return signedIn.value ? auth.getIdToken() : ''
  }

  const trial = createTrial({ read: () => readStored(TRIAL_KEY), write: value => writeStored(TRIAL_KEY, value) })
  const left = ref(trial.left())
  window.addEventListener('storage', ({ key }) => {
    if (key === TRIAL_KEY) left.value = trial.left()
  })
  /** The free questions left, or null for whoever does not need them. */
  const freeLeft = computed(() => auth.configured && auth.ready && !signedIn.value ? left.value : null)

  const engine = createEngine({
    page,
    mcp: {
      url: `${api}${ASSISTANT.mcp}`,
      fetch: async (input, init) => {
        const headers = new Headers(init?.headers)
        const bearer = await token()
        if (bearer) headers.set('authorization', `Bearer ${bearer}`)
        return fetch(input, { ...init, headers })
      },
    },
  })
  watch(uid, engine.forgetTools)

  const chat = shallowRef<AssistantChat>(blankChat(Date.now()))
  const turns = computed(() => chat.value.turns)
  const busy = ref(false)
  const steps = ref<ChatStep[]>([])
  const problem = ref<AssistantProblem | ''>('')
  /** What is being written. It stays there when the window closes or goes full screen. */
  const draft = ref('')
  const pictures = ref<ChatPicture[]>([])
  /** What a screen reader hears when the answer arrives. */
  const announcement = ref('')
  /** Answered in this visit. The others are from another moment, and the answer says from when. */
  const fresh = reactive(new Set<string>())

  // ── The saved chats ──

  const list = ref<ChatSummary[]>([])
  const home = ref<ChatHome>('browser')
  /** Saving them in the account is a choice, made in each browser. */
  const sync = ref(readStored(SYNC_KEY) === '1')
  const account = computed(() => sync.value ? uid.value : '')

  let channel: BroadcastChannel | undefined
  try {
    channel = new BroadcastChannel(`${ASSISTANT.storage}-assistant`)
  }
  catch { /* an old browser: its tabs meet when they save */ }

  let activeStore: AssistantChats | undefined
  const store: Promise<AssistantChats> = openChatStore(`${ASSISTANT.storage}-assistant`).then(async (db) => {
    const chats = createAssistantChats({ store: db, api: accountApi(api, token), announce: () => channel?.postMessage('') })
    activeStore = chats
    watch(chats.chats, value => (list.value = value), { flush: 'sync' })
    watch(chats.home, value => (home.value = value), { immediate: true, flush: 'sync' })
    watch(chats.noRoom, (full) => {
      if (full) problem.value = 'noRoom'
    })
    if (!account.value) await chats.refresh()
    return chats
  })
  if (channel) channel.onmessage = () => void store.then(chats => chats.refresh())

  /** The chat on screen, once it is saved: if it leaves the list, somebody deleted it. */
  let listed = ''
  let turn: AbortController | undefined

  /** Puts a chat on screen. What this page already had of it stays: it knows more. */
  function show(next: AssistantChat) {
    const mine = new Map(turns.value.map(one => [one.id, one]))
    chat.value = {
      ...next,
      turns: next.turns.map((one) => {
        const own = mine.get(one.id)
        return own?.at === one.at ? own : one
      }),
    }
    writeStored(OPEN_KEY, next.turns.length ? next.id : '', 'sessionStorage')
  }

  function setTurn(next: ChatTurn) {
    chat.value = {
      ...chat.value,
      title: chat.value.title || titleFrom(next.question),
      updatedAt: next.at,
      turns: [...turns.value.filter(one => one.id !== next.id), next],
    }
    writeStored(OPEN_KEY, chat.value.id, 'sessionStorage')
  }

  /** A question that waits belongs to its chat. What is written in the box goes with the person. */
  function leaveChat() {
    turn?.abort(new ChatFailure('stopped'))
    if (waiting.value?.turn) waiting.value = null
  }

  function newChat() {
    leaveChat()
    chat.value = blankChat(Date.now())
    listed = ''
    problem.value = ''
    writeStored(OPEN_KEY, '', 'sessionStorage')
  }

  async function openChat(id: string): Promise<boolean> {
    if (id === chat.value.id && turns.value.length && !busy.value) {
      const row = list.value.find(one => one.id === id)
      if (!row || row.updatedAt <= chat.value.updatedAt) return true
    }
    if (id !== chat.value.id) leaveChat()
    problem.value = ''
    try {
      const found = await (await store).open(id)
      if (!found) return false
      show(found)
      listed = found.id
      return true
    }
    catch {
      problem.value = 'open'
      return false
    }
  }

  /**
   * Saves the chat on screen, here and then in the account. The turn in progress is saved too, as cut off:
   * if the page closes now, the question is still there with its "Try again".
   */
  async function persist(saving: AssistantChat, upload: boolean) {
    const chats = await store
    const saved = await chats.save(saving)
    if (!saved) return
    if (chat.value === saving && !busy.value) show(saved)
    if (!upload) return
    const id = await chats.upload(saved.id)
    // Deleted from another device: what was asked afterwards has its own chat.
    if (id && id !== saved.id && chat.value.id === saved.id) await openChat(id)
  }

  /** What another tab or another device did to the chat on screen. */
  watch([list, busy], async () => {
    if (busy.value || !turns.value.length) return
    const { id, updatedAt, renamedAt } = chat.value
    const row = list.value.find(one => one.id === id)
    if (row) {
      listed = id
      if (row.updatedAt > updatedAt || row.renamedAt > renamedAt) {
        const found = await (await store).open(id).catch(() => null)
        if (found && chat.value.id === id && !busy.value) show(found)
      }
    }
    else if (listed === id) newChat()
  })

  /** On sign-out, or when the account no longer keeps them, its chat leaves the screen. */
  watch(account, (now, before) => {
    if (before) newChat()
    else listed = '' // The open local chat stays on screen while it joins the account.
    void activeStore?.setOwner(now).catch(() => {
      if (account.value === now) problem.value = 'open'
    })
  }, { flush: 'sync' })

  function setSync(on: boolean) {
    sync.value = on
    writeStored(SYNC_KEY, on ? '1' : null)
  }

  let syncedAt = Date.now()
  page.onReturn(() => {
    if (Date.now() - syncedAt < SYNC_EVERY_MS) return
    syncedAt = Date.now()
    void store.then(chats => chats.sync()).catch(() => {})
  })

  // ── What a question waits for ──

  /**
   * A question that cannot go out yet: it needs an AI or an account. It goes out by itself when it has both.
   * Without `turn`, it is what is written in the box: it stays there, with its pictures, and can still change.
   */
  const waiting = ref<{ for: Exclude<Missing, ''>, turn?: Question } | null>(null)
  const missing = () => missingFor({ signedIn: signedIn.value, accounts: auth.configured, left: left.value, connected: Boolean(engine.state.id) })

  /** Holds the question if something is missing. */
  function hold(question?: Question): boolean {
    const what = missing()
    if (!what) return false
    // A question from a button goes to the box: whoever has to sign in sees what will be asked.
    const known = turns.value.some(one => one.id === question?.id)
    if (what === 'account' && question && !known && !draft.value.trim()) {
      draft.value = question.text
      question = undefined
    }
    waiting.value = { for: what, ...(question ? { turn: question } : {}) }
    return true
  }

  function goOn() {
    const next = waiting.value
    // The daily limit of the site also asks for an account, with free questions left.
    if (!next || (next.for === 'account' && !signedIn.value)) return
    waiting.value = null
    if (next.turn) void send(next.turn.text, next.turn.id)
    else submit()
  }
  watch([() => engine.state.id, signedIn], goOn)

  /** The sign-in card. While a session is still loading, nobody is asked for an account. */
  const needsAccount = computed(() => waiting.value?.for === 'account' && auth.ready && !signedIn.value)
  watch(needsAccount, on => on && track('assistant_signin_prompt'))

  const pending = readStored(PENDING_KEY, 'sessionStorage')
  watch([waiting, draft], () => {
    const { for: what, turn: question = { text: draft.value, id: '' } } = waiting.value ?? {}
    writeStored(PENDING_KEY, what === 'account' && question.text ? JSON.stringify(question) : null, 'sessionStorage')
  })
  /** After a sign-in that left the page. */
  function restorePending() {
    if (!pending || waiting.value || draft.value) return
    try {
      const { text, id } = JSON.parse(pending) as Question
      const known = turns.value.some(one => one.id === id)
      if (!known) draft.value = String(text)
      waiting.value = { for: 'account', ...(known ? { turn: { text, id } } : {}) }
      goOn()
    }
    catch { /* not ours: nothing to go on with */ }
  }

  // ── Asking ──

  /** Where the visitor is. "This item" is the one of the open page. */
  function currentPage() {
    const { path, query } = router.currentRoute.value
    const own = withoutLocale(path)
    if (own === ASSISTANT.page) return undefined
    // Anyone can write an address and send it: only what looks like a slug reaches the model.
    const weapon = /^[\w-]{1,60}$/.exec(String(query.weapon ?? ''))?.[0]
    return { path: `${own.slice(0, 160)}${weapon ? `?weapon=${weapon}` : ''}`, title: document.title.slice(0, 160) }
  }

  async function read(ids: string[]): Promise<[string, string][]> {
    const chats = await store
    const found = await Promise.all(ids.map(async id => [id, await chats.image(id)] as const))
    return found.filter((one): one is [string, string] => Boolean(one[1]))
  }

  /** Asks `text`. With the `id` of a turn, asks it again with the pictures it had. */
  async function send(text: string, id = newChatId(), attached: ChatPicture[] = []) {
    const question = text.trim()
    const images = turns.value.find(one => one.id === id)?.images ?? attached.map(({ data: _, ...image }) => image)
    if (!(question || images.length) || busy.value || hold({ text: question, id })) return
    waiting.value = null
    const before = turns.value.filter(one => one.id !== id)
    const askedAt = Date.now()
    const asked: ChatTurn = { id, question, ...(images.length ? { images } : {}), askedAt, at: askedAt }
    const controller = turn = new AbortController()
    const { signal } = controller
    const engineId = engine.state.id
    const budget = engine.budget()
    busy.value = true
    problem.value = ''
    steps.value = []
    announcement.value = ''
    setTurn(asked)
    const chatId = chat.value.id
    /** False if the person changed chat: the answer belongs to one that is no longer on screen. */
    const onScreen = () => chat.value.id === chatId
    if (attached.length) (await store).attach(attached)
    void persist(chat.value, false)
    track('assistant_question', { n: before.length + 1 })

    const outputs: ToolOutput[] = []
    const families = new Set<string>()
    /** The site has no more lookups for a visitor today. */
    const spent = () => new ChatFailure(auth.configured ? 'account' : 'busy')
    async function callTool(name: string, args: Record<string, unknown>) {
      const family = familyOf(name)
      const settle = engine.trackStep(steps, family, stepDetail(args))
      try {
        const result = await guardCall(callSignal => engine.callTool(name, args, budget.toolChars, callSignal), { timeoutMs: TOOL_TIMEOUT_MS, signal, page })
        if (!signedIn.value && asksForAccount(result)) throw spent()
        if (!result.isError) {
          outputs.push({ name, text: result.text })
          families.add(family)
        }
        settle(result.isError ? 'error' : 'done')
        return result
      }
      catch (error) {
        settle('error')
        // Too many calls from this address: with an account, the visitor has a limit of their own.
        if (failureOf(error).code === 'busy' && !signedIn.value) throw spent()
        throw error
      }
    }

    /** After the question even in the same millisecond: the newest version of the turn wins. */
    const later = () => Math.max(Date.now(), askedAt + 1)
    try {
      await authReady()
      const free = freeLeft.value !== null
      await engine.prepare()
      const mine = await read(images.map(image => image.id))
      const earlier = new Map(await read(imagesToResend(before, mine.length)))
      const order = engine.order()
      const { text: said, model, trace } = await runTurn({
        ask: engine.ask,
        models: order,
        system: systemPrompt({
          instructions: engine.instructions(),
          language: new Intl.DisplayNames(['en'], { type: 'language' }).of(locale()) ?? 'English',
          // The day where the visitor is, as 2026-12-29.
          today: new Intl.DateTimeFormat('sv-SE').format(),
          page: currentPage(),
          short: budget.short,
          signedIn: signedIn.value,
          note: staleNote(before, askedAt),
        }),
        history: modelHistory(before, `${engineId}:${order[0]}`, budget.historyChars, earlier),
        question: userMessage(askedText(asked, mine.length), mine.map(([, data]) => data)),
        tools: engine.tools(),
        callTool,
        guard: run => guardCall(run, { timeoutMs: MODEL_TIMEOUT_MS, signal, page }),
      })
      // The answer arrived, so the question counts, also when nobody is looking at it any more.
      if (free) left.value = trial.spend()
      if (!onScreen()) return
      engine.answered(model)
      const blocks = blocksFor(outputs, said, sites)
      const cards = blocks.flatMap(block => block.kind === 'cards' ? block.cards : [])
      const at = later()
      fresh.add(id)
      setTurn({
        ...asked,
        at,
        answer: {
          text: said,
          at,
          model: `${engineId}:${model}`,
          blocks,
          followUps: followUpKeys(cards).map(({ key, name }) => t(key, { name })),
          families: [...families],
          trace,
        },
      })
      announcement.value = plainText(said)
    }
    catch (error) {
      if (!onScreen()) return
      const { code } = failureOf(error)
      setTurn({ ...asked, at: later(), unanswered: code })
      announcement.value = t(`assistant.fail.${code}`)
      if (code === 'account') waiting.value = { for: 'account', turn: { text: question, id } }
      else if (code !== 'stopped') track('assistant_error', { code })
      if (code === 'session') {
        // The Puter session ended: the question waits, and goes out by itself after connecting again.
        waiting.value = { for: 'engine', turn: { text: question, id } }
        engine.leave()
      }
    }
    finally {
      if (turn === controller) {
        turn = undefined
        busy.value = false
        steps.value = []
      }
      if (onScreen()) void persist(chat.value, true)
    }
  }

  const stop = () => turn?.abort(new ChatFailure('stopped'))
  window.addEventListener('pagehide', () => turn?.abort(new ChatFailure('interrupted')))

  /** What is written, with its pictures. */
  function submit() {
    if (busy.value || !(draft.value.trim() || pictures.value.length) || hold()) return
    const attached = pictures.value
    const text = draft.value
    pictures.value = []
    draft.value = ''
    void send(text, newChatId(), attached)
  }

  async function connect(run: () => Promise<unknown>, chosen: string) {
    problem.value = ''
    try {
      await run()
      if (chosen && engine.state.id) track('assistant_connect', { provider: chosen })
    }
    catch (error) {
      const { code } = failureOf(error)
      problem.value = code
      track('assistant_error', { code })
    }
  }

  /** The first time it opens: the chat of today and the connection that was already there. */
  let started: Promise<void> | undefined
  function start() {
    started ??= (async () => {
      void connect(engine.resume, '')
      const chats = await store
      await authReady()
      await chats.setOwner(account.value).catch(() => {})
      const remembered = readStored(OPEN_KEY, 'sessionStorage')
      if (remembered !== '' && !turns.value.length && !waiting.value && !draft.value) {
        const row = list.value.find(one => remembered ? one.id === remembered : Date.now() - one.updatedAt < RESUME_WITHIN_MS)
        if (row) await openChat(row.id)
      }
      restorePending()
    })()
    return started
  }

  return {
    engine: engine.state,
    chat, turns, busy, steps, problem, draft, pictures, announcement, fresh, waiting,
    list, home, sync, account, signedIn, freeLeft, needsAccount,
    accounts: computed(() => auth.configured),
    start, send, submit, stop, newChat, openChat, setSync,
    // Without an `await` before it: the Puter window has to open inside the click.
    connectPuter: () => connect(engine.connectPuter, 'puter'),
    connectKey: (...args: Parameters<typeof engine.connectKey>) => connect(() => engine.connectKey(...args), args[0]),
    pickModel: engine.pickModel,
    leave: () => {
      stop()
      engine.leave()
    },
    rename: async (id: string, name: string) => (await store).rename(id, name),
    remove: async (id: string) => (await store).remove(id),
    clear: async () => {
      const confirmed = account.value
      const open = chat.value.id
      if (await activeStore?.clear(confirmed) && confirmed === account.value && chat.value.id === open) newChat()
    },
    image: async (id: string) => (await store).image(id),
  }
}

export type Assistant = ReturnType<typeof createAssistant>
export type { EngineId }

let shared: Assistant | undefined

/** Only in the browser, inside a component that is not drawn on the server. */
export function useAssistant(): Assistant {
  // Outside the component that opened it: closing the window does not cut the answer.
  shared ??= effectScope(true).run(createAssistant)!
  return shared
}

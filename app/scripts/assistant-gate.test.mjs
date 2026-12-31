// The questions without an account, from the composable that joins it all: three answers, then the sign-in, and the
// question that waited goes out by itself.
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { reactive, ref } from 'vue'
import { loadApp } from './helpers/load-ts.mjs'

// What Nuxt gives. Only the outside is made up: the network, the session and the browser.
const auth = reactive({
  profile: null, ready: true, configured: true,
  get signedIn() { return Boolean(this.profile) },
  detect: () => true, init: async () => {}, getIdToken: async () => 'session-token',
})
globalThis.testAuth = () => auth
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '~/stores/auth') return { url: 'data:text/javascript,export const useAuthStore = () => globalThis.testAuth()', shortCircuit: true }
    return next(specifier.startsWith('~/') ? new URL(`../app/${specifier.slice(2)}.ts`, import.meta.url).href : specifier, context)
  },
})

const storage = () => {
  const rows = new Map()
  return { getItem: key => rows.get(key) ?? null, setItem: (key, value) => rows.set(key, value), removeItem: key => rows.delete(key) }
}
globalThis.window = Object.assign(new EventTarget(), { localStorage: storage(), sessionStorage: storage(), location: { origin: 'http://localhost:3312' } })
globalThis.document = Object.assign(new EventTarget(), { visibilityState: 'visible', title: 'Ash Prime Set' })
// An open channel keeps Node alive after the last test. Without it, the chat works as in an old browser.
globalThis.BroadcastChannel = undefined
const track = []
window.dataLayer = { push: ([, name, params]) => track.push([name, params]) }
const API = 'https://api.example'
Object.assign(globalThis, {
  useApiBase: () => API,
  useSiteOrigin: () => 'https://tennoledger.com',
  useNuxtApp: () => ({ $i18n: { t: key => key, locale: ref('es') } }),
  useRouter: () => ({ currentRoute: ref({ path: '/es/set/ash_prime_set', query: {} }) }),
  $fetch: async () => { throw new Error('the account is not used here') },
})

const sent = []
/** What the model says next: a text, a call to a tool, or an HTTP error. */
let model = () => ({ content: 'An answer' })
/** What the site answers to a tool. */
let tool = () => ({ content: [{ type: 'text', text: '{"items":[]}' }] })
const json = (body, status = 200) => new Response(JSON.stringify(body), { status })
globalThis.fetch = async (input, init = {}) => {
  const url = String(input)
  const body = init.body ? JSON.parse(init.body) : undefined
  sent.push({ url, body, authorization: new Headers(init.headers).get('authorization') })
  if (url === `${API}/mcp`) {
    const result = body.method === 'initialize' ? { instructions: 'THE SITE' } : body.method === 'tools/list' ? { tools: [{ name: 'search' }] } : tool()
    return json({ jsonrpc: '2.0', id: body.id, result })
  }
  if (url.endsWith('/models')) return json({ data: [] })
  const message = model()
  return typeof message === 'number' ? json({}, message) : json({ choices: [{ message: { role: 'assistant', ...message } }] })
}

const { useAssistant } = await loadApp('composables/useAssistant.ts')
const chat = useAssistant()
const settled = async () => {
  for (let i = 0; i < 40 || chat.busy.value; i++) {
    assert.ok(i < 2000, 'the question never ended')
    await new Promise(resolve => setTimeout(resolve, 1))
  }
}
async function type(text) {
  chat.draft.value = text
  chat.submit()
  await settled()
}
const questions = () => chat.turns.value.map(turn => turn.question)
const names = () => track.map(([name]) => name)

test('before the connection the question stays in the box, and goes out when there is an AI', async () => {
  await type('one')
  assert.equal(chat.waiting.value.for, 'engine')
  assert.equal(chat.draft.value, 'one')
  await chat.connectKey('gemini', 'my-secret-key', false)
  await settled()
  assert.deepEqual(questions(), ['one'])
  assert.equal(chat.turns.value[0].answer.text, 'An answer')
  assert.equal(chat.draft.value, '')
  assert.equal(chat.freeLeft.value, 2)
})

test('a question that failed or was stopped does not count', async () => {
  model = () => 503
  await type('fails')
  assert.equal(chat.turns.value.at(-1).unanswered, 'failed')
  assert.equal(chat.freeLeft.value, 2)
  model = () => {
    chat.stop()
    return { content: 'late' }
  }
  await type('stopped')
  assert.equal(chat.turns.value.at(-1).unanswered, 'stopped')
  assert.equal(chat.freeLeft.value, 2)
  model = () => ({ content: 'An answer' })
})

test('when the site has no more free calls today, it asks for an account and the question does not count', async () => {
  model = () => ({ content: null, tool_calls: [{ id: '1', function: { name: 'search', arguments: '{}' } }] })
  tool = () => ({ isError: true, content: [{ type: 'text', text: 'The 40 free calls of today are used. Tell the person that a free account at https://x/developers gives a key with 5000 calls a day.' }] })
  await type('daily limit')
  assert.equal(chat.turns.value.at(-1).unanswered, 'account')
  assert.equal(chat.needsAccount.value, true)
  assert.equal(chat.freeLeft.value, 2)
  model = () => ({ content: 'An answer' })
  tool = () => ({ content: [{ type: 'text', text: '{"items":[]}' }] })
})

test('the fourth question keeps its text, asks to sign in, and goes out by itself afterwards', async () => {
  await type('two')
  await type('three')
  assert.equal(chat.freeLeft.value, 0)
  assert.equal(chat.needsAccount.value, false, 'nobody is asked before there is a question')
  const asked = sent.length
  track.length = 0
  await type('four')
  assert.equal(chat.draft.value, 'four')
  assert.equal(chat.needsAccount.value, true)
  assert.equal(sent.length, asked, 'nothing goes out before the sign-in')
  assert.deepEqual(names(), ['assistant_signin_prompt'])
  // A sign-in that leaves the page finds the text on its return.
  assert.equal(JSON.parse(window.sessionStorage.getItem('tenno:assistant:pending')).text, 'four')

  auth.profile = { uid: 'u1' }
  await settled()
  assert.equal(questions().at(-1), 'four')
  assert.equal(chat.turns.value.at(-1).answer.text, 'An answer')
  assert.equal(chat.draft.value, '')
  assert.equal(chat.needsAccount.value, false)
  assert.equal(chat.freeLeft.value, null, 'with an account there is no counter')
  assert.equal(window.sessionStorage.getItem('tenno:assistant:pending'), null)
  await type('five')
  assert.equal(chat.turns.value.at(-1).answer.text, 'An answer')
})

test('a suggested question at the limit goes to the box, where it can be read', async () => {
  auth.profile = null
  await settled()
  await chat.send('a suggestion')
  assert.equal(chat.draft.value, 'a suggestion')
  assert.equal(chat.needsAccount.value, true)
})

test('the session goes only to the site, and the key only to its provider', () => {
  const toSite = sent.filter(one => one.url.startsWith(API))
  const toModel = sent.filter(one => !one.url.startsWith(API))
  assert.ok(toSite.some(one => one.authorization === 'Bearer session-token'), 'signed in, the tools know who asks')
  assert.ok(toSite.some(one => one.authorization === null), 'signed out, no header')
  assert.ok(!JSON.stringify(toSite).includes('my-secret-key'))
  assert.ok(toModel.length && toModel.every(one => one.authorization === 'Bearer my-secret-key'))
  assert.ok(!JSON.stringify(toModel).includes('session-token'))
})

test('the events say how it is used, never what was asked', () => {
  const allowed = { assistant_question: ['n'], assistant_signin_prompt: [], assistant_error: ['code'], assistant_connect: ['provider'] }
  assert.ok(track.length)
  for (const [name, params] of track) assert.deepEqual(Object.keys(params).filter(key => key !== 'tool').sort(), allowed[name], name)
  assert.ok(!/four|five|suggestion|secret|u1/.test(JSON.stringify(track)))
})

test('a clear waiting for a token expires when sync turns off and back on', async () => {
  const cleared = []
  globalThis.$fetch = async (url, { method, headers }) => {
    if (method === 'DELETE') cleared.push([url, headers['x-chat-owner']])
    return { data: method === 'PUT' ? { rev: 1 } : [] }
  }
  const { useAssistant: freshAssistant } = await loadApp('composables/useAssistant.ts?clear')
  auth.profile = { uid: 'first' }
  const history = freshAssistant()
  await history.start()
  history.setSync(true)
  await new Promise(setImmediate)
  const started = Promise.withResolvers()
  const pending = Promise.withResolvers()
  const getToken = auth.getIdToken
  auth.getIdToken = () => { started.resolve(); return pending.promise }
  const clearing = history.clear()
  await started.promise
  history.setSync(false)
  history.setSync(true)
  auth.getIdToken = getToken
  pending.resolve('session-token')
  await clearing
  assert.deepEqual(cleared, [])
  await history.clear()
  assert.deepEqual(cleared, [[`${API}/me/chats`, 'first']])
})

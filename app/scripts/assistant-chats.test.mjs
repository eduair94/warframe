// The saved chats: limits, copies that become one, the account, and what the model reads of them.
import assert from 'node:assert/strict'
import test from 'node:test'
import { createSSRApp, ref, shallowRef, watch } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { loadApp } from './helpers/load-ts.mjs'
import { loadSsrComponent } from './helpers/ssr-component.mjs'

const { memoryChatStore } = await loadApp('utils/assistant/chat-db.ts')
const { createAssistantChats } = await loadApp('utils/assistant/chat-sync.ts')
const { blankChat, CHAT_MAX_AGE_MS, fitChat, jsonBytes, MAX_CHATS, mergeChats, newChatId, readChat, readTrace, sameChat, summaryOf, titleFrom } = await loadApp('utils/assistant/chats.ts')
const { modelHistory, staleNote } = await loadApp('utils/assistant/history.ts')
const { imagesToResend, isImageData, keptImages } = await loadApp('utils/assistant/images.ts')

let clock = 1_800_000_000_000
const now = () => clock
const tick = () => ++clock
const turnOf = (question, text, at = tick()) =>
  ({ id: newChatId(), question, askedAt: at, at, ...(text ? { answer: { text, at, model: 'puter:a' } } : { unanswered: 'stopped' }) })
const chatOf = (...turns) => ({ ...blankChat(turns[0].askedAt), title: '', updatedAt: turns.at(-1).at, turns })

test('a chat is read from data without guarantees', () => {
  const chat = chatOf(turnOf('How much is Ash?', 'A lot'))
  assert.equal(readChat(JSON.parse(JSON.stringify(chat)), clock).title, 'How much is Ash?')
  assert.equal(readChat({ ...chat, v: 9 }, clock), null)
  assert.equal(readChat({ ...chat, turns: [] }, clock), null)
  // A code of failure that does not exist reads as a cut. The one that asks for an account exists.
  const failed = unanswered => readChat({ ...chat, turns: [{ ...turnOf('x'), unanswered }] }, clock).turns[0].unanswered
  assert.equal(failed('<b>'), 'interrupted')
  assert.equal(failed('account'), 'account')
  // A clock ahead of time does not leave the chat on top forever.
  assert.ok(readChat({ ...chat, updatedAt: clock * 2 }, clock).updatedAt < clock + 86_400_000)
  assert.ok(titleFrom('word '.repeat(40)).length <= 61)
})

test('only blocks that can be drawn, and links that open a page', () => {
  const answer = { text: 'x', at: clock, model: 'm', blocks: [
    { kind: 'cards', cards: [{ url: '/set/ash', title: 'T', price: 4 }, { url: 'javascript:alert(1)', title: 'bad' }] },
    { kind: 'other', cards: [1] },
    { kind: 'series', name: 'Empty', points: [] },
    { kind: 'series', name: 'Ash', points: [{ date: '2026-12-01', value: 4 }] },
  ] }
  const { blocks } = readChat({ ...chatOf(turnOf('x')), turns: [{ ...turnOf('x'), answer }] }, clock).turns[0].answer
  assert.deepEqual(blocks.map(block => block.kind), ['cards', 'series'])
  assert.ok(!JSON.stringify(blocks).includes('javascript:'))
})

test('a call without its result drops the whole trace: the provider would refuse it', () => {
  const calls = { role: 'assistant', tool_calls: [{ id: '1', function: { name: 'a', arguments: '{}' } }] }
  assert.equal(readTrace([calls]), undefined)
  assert.equal(readTrace([calls, { role: 'tool', tool_call_id: '1', content: 'r' }]).length, 2)
})

test('a chat that is too heavy loses what hurts least', () => {
  const heavy = chatOf(...Array.from({ length: 30 }, (_, i) => turnOf(`q${i}`, 'x'.repeat(30_000))))
  const fitted = fitChat(heavy)
  assert.ok(jsonBytes(fitted) <= 500_000)
  assert.equal(fitted.turns.at(-1).question, 'q29')
  // One question with many lookups fits too: it loses its notes and not the answer.
  const single = turnOf('one', 'answer')
  single.answer.trace = [{ role: 'assistant', content: 'x'.repeat(900_000) }]
  const light = fitChat(chatOf(single))
  assert.ok(jsonBytes(light) <= 500_000)
  assert.equal(light.turns[0].answer.text, 'answer')
})

test('two copies become one, whatever the order', () => {
  const base = chatOf(turnOf('a', 'A'))
  const left = { ...base, turns: [...base.turns, turnOf('b', 'B')], updatedAt: tick() }
  const right = { ...base, turns: [...base.turns, turnOf('c', 'C')], title: 'Name', renamedAt: tick(), updatedAt: tick() }
  const one = mergeChats(left, right)
  assert.deepEqual(one.turns.map(t => t.question), ['a', 'b', 'c'])
  assert.equal(one.title, 'Name')
  assert.ok(sameChat(one, mergeChats(right, left)), 'the order cannot change the result')
})

test('the model reads the answered turns, within its room', () => {
  const turn = turnOf('q', 'R')
  turn.answer.trace = [
    { role: 'assistant', content: null, tool_calls: [{ id: '1', function: { name: 'a', arguments: '{}' }, extra_content: { google: { thought_signature: 'f' } } }] },
    { role: 'tool', tool_call_id: '1', content: 'fact' },
    { role: 'assistant', content: 'R' },
  ]
  assert.ok(JSON.stringify(modelHistory([turn], 'puter:a', 10_000)).includes('thought_signature'))
  assert.ok(!JSON.stringify(modelHistory([turn], 'groq:b', 10_000)).includes('thought_signature'), 'a signature belongs to its model')
  assert.deepEqual(modelHistory([turnOf('no answer')], 'x', 10_000), [])
  // Without room for the result, the turn travels as question and answer.
  assert.equal(modelHistory([turn], 'puter:a', 150).length, 2)
  // Prices move all day: what was read three hours ago is read again.
  assert.equal(staleNote([turn], clock + 1000), '')
  assert.match(staleNote([turn], clock + 3 * 3_600_000), /Look the data up again/)
})

test('pictures: which ones are drawn, kept and sent again', () => {
  assert.ok(isImageData('data:image/webp;base64,AAAA'))
  assert.ok(!isImageData('data:image/svg+xml;base64,AAAA'))
  assert.equal(keptImages([{ images: Array.from({ length: 80 }, (_, i) => `i${i}`), usedAt: 1 }]).size, 60)
  const pictured = { ...turnOf('q', 'r'), images: ['1', '2', '3', '4', '5'].map(id => ({ id, width: 1, height: 1 })) }
  assert.deepEqual(imagesToResend([pictured], 2), ['5', '4'])
})

/** An account made up here, with the same rule as the server. */
function fakeAccount() {
  const rows = new Map()
  const gone = new Map()
  const images = new Map()
  const api = {
    list: async () => [...rows.values()].map(({ chat, rev }) => ({ ...summaryOf(chat), rev })),
    get: async (_owner, id) => rows.get(id) ?? null,
    put: async (_owner, chat) => {
      if (gone.has(chat.id)) return { goneAt: gone.get(chat.id) }
      const mine = rows.get(chat.id)
      const merged = mine ? mergeChats(mine.chat, chat) : chat
      const rev = (mine?.rev ?? 0) + 1
      rows.set(chat.id, { chat: merged, rev })
      return sameChat(merged, chat) ? { rev } : { rev, chat: merged }
    },
    remove: async (_owner, id) => {
      rows.delete(id)
      gone.set(id, clock)
    },
    clear: async () => { rows.clear(); return true },
    image: async (_owner, id) => images.get(id) ?? null,
    putImage: async (_owner, id, data) => images.set(id, data),
  }
  return { api, rows }
}
const device = account => createAssistantChats({ store: memoryChatStore(), api: account.api, now })

test('a clear waiting for sync cannot reach the next account', async () => {
  const { api } = fakeAccount()
  const cleared = []
  api.clear = async owner => { cleared.push(owner); return true }
  const phone = device({ api })
  await phone.setOwner('first')
  const pending = Promise.withResolvers()
  api.list = async owner => owner === 'first' ? pending.promise : []
  const syncing = phone.sync()
  await Promise.resolve()
  const clearing = phone.clear('first')
  const switching = phone.setOwner('second')
  pending.resolve([])
  await Promise.all([syncing, clearing, switching])
  await phone.clear('first') // a stale confirmation
  assert.deepEqual(cleared, [])
  await phone.clear('second')
  assert.deepEqual(cleared, ['second'])
})

test('finishing an old account clear keeps the new local history', async () => {
  const { api } = fakeAccount()
  const pending = Promise.withResolvers()
  const sent = Promise.withResolvers()
  api.clear = async owner => { sent.resolve(owner); await pending.promise; return true }
  const phone = device({ api })
  await phone.setOwner('first')
  const clearing = phone.clear('first')
  assert.equal(await sent.promise, 'first')
  const switching = phone.setOwner('')
  const saved = await phone.save(chatOf(turnOf('local', 'answer')))
  pending.resolve()
  await Promise.all([clearing, switching])
  assert.equal((await phone.open(saved.id))?.id, saved.id)
  await phone.clear('')
  assert.equal(await phone.open(saved.id), null)
})

test('the previous history stops accepting actions before the next account loads', async () => {
  const phone = device(fakeAccount())
  await phone.setOwner('first')
  const saved = await phone.save(chatOf(turnOf('first only', 'answer')))
  assert.equal(phone.chats.value[0].id, saved.id)
  const switching = phone.setOwner('second')
  assert.deepEqual(phone.chats.value, [])
  await switching
  assert.deepEqual(phone.chats.value, [])
  await phone.setOwner('first')
  assert.equal((await phone.open(saved.id)).id, saved.id)
})

test('reconnecting the same account cannot revive a queued clear', async () => {
  const { api } = fakeAccount()
  const cleared = []
  api.clear = async owner => { cleared.push(owner); return true }
  const phone = device({ api })
  await phone.setOwner('first')
  const pending = Promise.withResolvers()
  const started = Promise.withResolvers()
  const list = api.list
  api.list = async () => { api.list = list; started.resolve(); return pending.promise }
  const syncing = phone.sync()
  await started.promise
  const clearing = phone.clear('first')
  const leaving = phone.setOwner('')
  const saved = await phone.save(chatOf(turnOf('after disconnect', 'answer')))
  const returning = phone.setOwner('first')
  pending.resolve([])
  await Promise.all([syncing, leaving, returning])
  assert.deepEqual(cleared, [])
  assert.equal(await clearing, false)
  assert.equal((await phone.open(saved.id)).id, saved.id)
})

test('a local chat saved while the account is clearing survives a reconnect', async () => {
  const { api } = fakeAccount()
  const pending = Promise.withResolvers()
  const sent = Promise.withResolvers()
  api.clear = async () => { sent.resolve(); await pending.promise; return true }
  const phone = device({ api })
  await phone.setOwner('first')
  const clearing = phone.clear('first')
  await sent.promise
  const leaving = phone.setOwner('')
  const saved = await phone.save(chatOf(turnOf('new chat', 'answer')))
  const returning = phone.setOwner('first')
  await new Promise(setImmediate)
  assert.equal(phone.chats.value[0].id, saved.id)
  pending.resolve()
  await Promise.all([leaving, returning])
  assert.equal((await phone.open(saved.id))?.id, saved.id)
  assert.equal(await clearing, false)
})

test('a later chat is not part of an earlier clear', async () => {
  const { api } = fakeAccount()
  const sent = Promise.withResolvers()
  const pending = Promise.withResolvers()
  api.clear = async () => { sent.resolve(); await pending.promise; return true }
  const store = memoryChatStore()
  store.putImage = async () => { throw new Error('full disk') }
  const phone = createAssistantChats({ store, api, now })
  await phone.setOwner('first')
  const old = await phone.save(chatOf(turnOf('old', 'answer')))
  const clearing = phone.clear('first')
  await sent.promise
  const image = { id: newChatId(), width: 1, height: 1 }
  const data = 'data:image/webp;base64,AAAA'
  phone.attach([{ ...image, data }])
  const saved = await phone.save(chatOf({ ...turnOf('new', 'answer'), images: [image] }))
  pending.resolve()
  await clearing
  assert.equal(await phone.open(old.id), null)
  assert.equal((await phone.open(saved.id))?.id, saved.id)
  await phone.upload(saved.id)
  assert.equal(await api.image('first', image.id), data)
})

test('a queued account clear stops when sync has already uploaded a new chat', async () => {
  const account = fakeAccount()
  const phone = device(account)
  await phone.setOwner('first')
  const old = await phone.save(chatOf(turnOf('old', 'answer')))
  await phone.upload(old.id)
  const pending = Promise.withResolvers()
  const started = Promise.withResolvers()
  const { list } = account.api
  account.api.list = async owner => {
    const rows = await list(owner)
    account.api.list = list
    started.resolve()
    await pending.promise
    return rows
  }
  const syncing = phone.sync()
  await started.promise
  const clearing = phone.clear('first')
  const saved = await phone.save(chatOf(turnOf('after confirmation', 'answer')))
  const uploading = phone.upload(saved.id)
  pending.resolve()
  await Promise.all([syncing, uploading])
  await phone.sync()
  assert.equal((await phone.open(saved.id))?.id, saved.id)
  assert.equal((await phone.open(old.id))?.id, old.id)
  assert.equal(await clearing, false)
  await phone.clear('first')
  assert.equal(account.rows.size, 0)
  assert.deepEqual(phone.chats.value, [])
})

test('two confirmations for the same list do not send two account deletions', async () => {
  const { api } = fakeAccount()
  const cleared = []
  api.clear = async owner => { cleared.push(owner); return true }
  const phone = device({ api })
  await phone.setOwner('first')
  await phone.save(chatOf(turnOf('saved', 'answer')))
  await Promise.all([phone.clear('first'), phone.clear('first')])
  assert.deepEqual(cleared, ['first'])
})

test('the confirmation names the deletion target even after a failed save', async () => {
  const account = ref('first')
  const list = ref([summaryOf(chatOf(turnOf('saved', 'answer')))])
  const cleared = []
  const history = await loadSsrComponent(new URL('../app/components/AssistantHistory.vue', import.meta.url), {
    ref, shallowRef, watch, onBeforeUnmount: () => {},
    useI18n: () => ({ locale: ref('en'), t: key => key }),
    useAssistant: () => ({
      list, chat: ref(blankChat(clock)),
      home: ref('nowhere'), account, clear: async () => cleared.push(account.value),
    }),
  })
  const state = history.setup({}, { emit() {}, expose() {} })
  const render = () => {
    const app = createSSRApp({ ...history, setup: () => state })
    for (const name of ['VBtn', 'VTextField', 'VAlert', 'VSwitch']) app.component(name, { render: () => null })
    return renderToString(app)
  }
  state.confirming.value = true
  assert.match(await render(), /assistant.history.clearAccount/)
  account.value = ''
  await state.clearAll()
  assert.deepEqual(cleared, [])
  state.confirming.value = true
  assert.match(await render(), /assistant.history.clearHere/)
  list.value = []
  list.value = [summaryOf(chatOf(turnOf('new', 'answer')))]
  await state.clearAll()
  assert.deepEqual(cleared, [])
  state.confirming.value = true
  await state.clearAll()
  assert.deepEqual(cleared, [''])
})

test('two devices with the same account show the same chats', async () => {
  const account = fakeAccount()
  const phone = device(account)
  const laptop = device(account)

  // Without an account it stays in this browser and nothing travels.
  await phone.setOwner('')
  const first = await phone.save(chatOf(turnOf('one', '1')))
  await phone.upload(first.id)
  assert.equal(account.rows.size, 0)
  assert.equal(phone.home.value, 'nowhere', 'memory is not a place that lasts')

  // On connect, what is in this browser joins the account, and the other device sees it.
  await phone.setOwner('u')
  assert.equal(account.rows.size, 1)
  await laptop.setOwner('u')
  assert.deepEqual(laptop.chats.value.map(c => c.id), [first.id])
  const there = await laptop.open(first.id)
  assert.equal(there.turns[0].answer.text, '1')

  // Both go on with the same chat. No turn is lost.
  await phone.save({ ...first, turns: [...first.turns, turnOf('two', '2')], updatedAt: tick() })
  await laptop.save({ ...there, turns: [...there.turns, turnOf('three', '3')], updatedAt: tick() })
  await phone.upload(first.id)
  await laptop.upload(first.id)
  await phone.sync()
  assert.deepEqual((await phone.open(first.id)).turns.map(t => t.question), ['one', 'two', 'three'])

  await phone.rename(first.id, '  My chat  ')
  await laptop.sync()
  assert.equal(laptop.chats.value[0].title, 'My chat')

  // A deletion can be undone. Once it is final, it also leaves the other device.
  const removed = await phone.remove(first.id)
  assert.equal(phone.chats.value.length, 0)
  await removed.undo()
  assert.equal(phone.chats.value.length, 1)
  await (await phone.remove(first.id)).commit()
  assert.equal(account.rows.size, 0)
  await laptop.sync()
  assert.equal(laptop.chats.value.length, 0)

  // Disconnecting takes the chats of the account out of this browser, and not out of the account.
  const kept = await phone.save(chatOf(turnOf('stays', 'yes')))
  await phone.upload(kept.id)
  await phone.setOwner('')
  assert.equal(phone.chats.value.length, 0)
  assert.equal(account.rows.size, 1)
})

test('a chat that the account refuses does not stop the others, and stays in this browser', async () => {
  const strict = fakeAccount()
  const { put } = strict.api
  const tries = []
  strict.api.put = async (owner, chat) => {
    tries.push(chat.title)
    if (chat.title === 'heavy') throw Object.assign(new Error('413'), { statusCode: 413 })
    if (chat.title === 'no quota') throw Object.assign(new Error('429'), { statusCode: 429 })
    return put(owner, chat)
  }
  const tablet = device(strict)
  await tablet.setOwner('')
  for (const title of ['heavy', 'light', 'other']) await tablet.save(chatOf(turnOf(title, 'x')))
  await tablet.setOwner('u')
  assert.equal(strict.rows.size, 2)
  assert.equal(tablet.chats.value.length, 3)
  // Without quota all of them would fail: the round ends there.
  const other = device(strict)
  await other.setOwner('')
  tries.length = 0
  for (const title of ['no quota', 'no quota']) await other.save(chatOf(turnOf(title, 'x')))
  await other.setOwner('u')
  assert.equal(tries.length, 1)
})

test('the limit and the age keep themselves', async () => {
  const full = device(fakeAccount())
  await full.setOwner('')
  for (let i = 0; i < MAX_CHATS + 3; i++) await full.save(chatOf(turnOf(`n${i}`, 'x')))
  assert.equal(full.chats.value.length, MAX_CHATS)
  clock += CHAT_MAX_AGE_MS + 1
  await full.save(chatOf(turnOf('new', 'x')))
  assert.equal(full.chats.value.length, 1)
})

// The turn of the assistant: the loop of tools, its limits, each provider and their errors.
import assert from 'node:assert/strict'
import test from 'node:test'
import { loadApp } from './helpers/load-ts.mjs'

const { ChatFailure } = await loadApp('utils/assistant/failure.ts')
const { guardCall } = await loadApp('utils/assistant/guard.ts')
const { asksForAccount, createMcpClient, parseRpc, toModelTools } = await loadApp('utils/assistant/mcp.ts')
const { askProvider, budgetOf, failureFrom, modelsFor, PLACEHOLDER_SIGNATURE, PROVIDER_IDS } = await loadApp('utils/assistant/providers.ts')
const { forPuter, puterFailure } = await loadApp('utils/assistant/puter.ts')
const { runTurn } = await loadApp('utils/assistant/turn.ts')

const code = expected => (error) => {
  assert.ok(error instanceof ChatFailure, `expected a ChatFailure: ${String(error)}`)
  assert.equal(error.code, expected)
  return true
}
const TOOLS = [{ type: 'function', function: { name: 'search', description: 'x', parameters: { type: 'object' } } }]
const wants = (id, args = '{}', name = 'search') => ({ role: 'assistant', content: null, tool_calls: [{ id, function: { name, arguments: args } }] })
const says = content => ({ role: 'assistant', content })

function turn(answers, extra = {}) {
  const asked = []
  const options = {
    ask: async ({ model, messages, tools }) => {
      asked.push({ model, messages: [...messages], tools })
      const next = answers.shift()
      if (!next) throw new Error('the loop asked once too often')
      if (next instanceof Error) throw next
      return next
    },
    models: ['a', 'b'],
    system: 'S',
    history: [],
    question: { role: 'user', content: 'how much?' },
    tools: TOOLS,
    callTool: async (name, args) => ({ text: JSON.stringify({ name, args }), isError: false }),
    ...extra,
  }
  return { asked, options, run: () => runTurn(options) }
}

test('a turn runs the tools, reads them and answers', async () => {
  const simple = turn([wants('1', '{"q":"ash prime"}'), says('Done')])
  const done = await simple.run()
  assert.equal(done.text, 'Done')
  assert.equal(done.cut, false)
  assert.deepEqual(done.trace.map(m => m.role), ['assistant', 'tool', 'assistant'])
  assert.match(String(simple.asked[1].messages.at(-1).content), /ash prime/)
})

test('broken arguments run the tool with none', async () => {
  const broken = turn([wants('1', '{"q":'), says('ok')])
  assert.equal(JSON.parse(String((await broken.run()).trace[1].content)).args.q, undefined)
})

test('a tool that fails is told to the model; a stopped turn and one that needs an account end', async () => {
  const failing = turn([wants('1'), says('ok')], { callTool: async () => { throw new ChatFailure('tools', '503') } })
  assert.match(String((await failing.run()).trace[1].content), /^Error: /)
  for (const reason of ['stopped', 'interrupted', 'account']) {
    const ended = turn([wants('1')], { callTool: async () => { throw new ChatFailure(reason) } })
    await assert.rejects(ended.run(), code(reason))
  }
})

test('out of rounds: the last question goes without tools and asks to close', async () => {
  const endless = turn([wants('1'), wants('2'), says('So far')], { maxRounds: 2 })
  const closed = await endless.run()
  assert.equal(closed.cut, true)
  assert.deepEqual(endless.asked[2].tools, [])
  assert.match(String(endless.asked[2].messages.at(-1).content), /already found/)
})

test('a model that is gone leaves the list, and a slow one goes last', async () => {
  const missing = turn([new ChatFailure('model'), says('ok')])
  assert.equal((await missing.run()).model, 'b')
  assert.deepEqual(missing.options.models, ['b'])
  const slow = turn([new ChatFailure('timeout')])
  await assert.rejects(slow.run(), code('timeout'))
  assert.deepEqual(slow.options.models, ['b', 'a'])
  await assert.rejects(turn([new ChatFailure('credit')]).run(), code('credit'))
  await assert.rejects(turn([new TypeError('Failed to fetch')]).run(), code('connection'))
  await assert.rejects(turn([says('')]).run(), code('blocked'))
})

test('every call ends: out of time, or stopped', async () => {
  await assert.rejects(guardCall(() => new Promise(() => {}), { timeoutMs: 20 }), code('timeout'))
  const stop = new AbortController()
  let cancelled = false
  const waiting = guardCall(signal => new Promise(() => signal.addEventListener('abort', () => { cancelled = true })), { timeoutMs: 5000, signal: stop.signal })
  stop.abort()
  await assert.rejects(waiting, code('stopped'))
  assert.ok(cancelled, 'stopping has to cancel the request')
})

test('a phone that cut the request in the background repeats it once on return', async () => {
  let hidden = true
  const listeners = new Set()
  const page = {
    hidden: () => hidden,
    onReturn: (callback) => {
      listeners.add(callback)
      return () => listeners.delete(callback)
    },
  }
  let tries = 0
  const resumed = guardCall(async () => {
    if (++tries === 1) throw new TypeError('Failed to fetch')
    return 'ok'
  }, { timeoutMs: 1000, page })
  setTimeout(() => {
    hidden = false
    for (const callback of listeners) callback()
  }, 10)
  assert.equal(await resumed, 'ok')
  assert.equal(tries, 2)
  // In view, a lost connection is told: it does not repeat by itself.
  tries = 0
  await assert.rejects(guardCall(async () => {
    tries++
    throw new TypeError('x')
  }, { timeoutMs: 1000, page }), code('connection'))
  assert.equal(tries, 1)
})

test('each provider gets the shape it accepts, and never the key in the address', async () => {
  let sent
  const answer = (status, body) => async (url, init = {}) => {
    sent = { url, init }
    return new Response(JSON.stringify(body), { status })
  }
  const { signal } = new AbortController()
  const history = [{ role: 'user', content: 'x' }, wants('1'), { role: 'tool', tool_call_id: '1', content: '[]' }]

  for (const id of PROVIDER_IDS) {
    const message = await askProvider(answer(200, { choices: [{ message: says('hi') }] }), id, 'the-key', { model: 'm', messages: history, tools: TOOLS, signal })
    assert.equal(message.content, 'hi')
    const body = JSON.parse(String(sent.init.body))
    const extra = body.messages[1].tool_calls[0].extra_content
    // Gemini refuses a call without a signature. The others refuse the field.
    if (id === 'gemini') assert.equal(extra.google.thought_signature, PLACEHOLDER_SIGNATURE)
    else assert.equal(extra, undefined)
    assert.equal(body.max_tokens, budgetOf(id).maxTokens)
    assert.ok(sent.url.startsWith('https://'))
    assert.ok(!sent.url.includes('the-key'), 'the key cannot go in the address')
  }
  await assert.rejects(askProvider(answer(200, { choices: [{ finish_reason: 'content_filter' }] }), 'openai', 'k', { model: 'm', messages: [], tools: [], signal }), code('blocked'))

  assert.equal(failureFrom(401, '').code, 'key')
  assert.equal(failureFrom(400, '{"error":{"message":"API key not valid"}}').code, 'key')
  assert.equal(failureFrom(429, 'rate limit').code, 'busy')
  assert.equal(failureFrom(429, '{"code":"insufficient_quota"}').code, 'credit')
  // A free key over its limit for a minute: Groq and Gemini add a word about billing.
  assert.equal(failureFrom(429, 'You exceeded your current quota, please check your plan and billing details').code, 'busy')
  assert.equal(failureFrom(413, 'Request too large. Upgrade at https://console.groq.com/settings/billing').code, 'long')
  assert.equal(failureFrom(400, 'Billing is not active for this project').code, 'credit')
  assert.equal(failureFrom(413, '').code, 'long')
  assert.equal(failureFrom(404, 'model').code, 'model')
  assert.equal(failureFrom(500, 'what somebody wrote').detail, '500')

  const models = await modelsFor(answer(200, { data: [{ id: 'models/gemini-3.8-flash' }, { id: 'models/gemini-embedding-1' }, { id: 'models/gemini-3.8-flash-image' }] }), 'gemini', 'k')
  assert.deepEqual(models, ['gemini-flash-latest', 'gemini-3.8-flash'])
  await assert.rejects(modelsFor(answer(400, {}), 'gemini', 'k'), code('key'))
})

test('the MCP client reads the tools and calls them', async () => {
  assert.deepEqual(parseRpc('{"result":1}'), { result: 1 })
  assert.deepEqual(parseRpc('event: message\ndata: {"result":2}\n\n'), { result: 2 })
  assert.throws(() => parseRpc(''), code('tools'))
  const sent = []
  const client = createMcpClient(async (_url, init) => {
    const body = JSON.parse(String(init.body))
    sent.push(body)
    const result = body.method === 'initialize'
      ? { instructions: 'I' }
      : body.method === 'tools/list' ? { tools: [{ name: 'a', inputSchema: { $schema: 'x', type: 'object' }, _meta: { core: true } }, { name: 'b' }] } : { content: [{ type: 'text', text: 'fact' }] }
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result }))
  }, '/mcp', 'x')
  const { instructions, tools } = await client.open()
  assert.equal(instructions, 'I')
  assert.deepEqual(toModelTools(tools).map(t => t.function.name), ['a', 'b'])
  assert.deepEqual(toModelTools(tools, true).map(t => t.function.name), ['a'])
  assert.equal(toModelTools(tools)[0].function.parameters.$schema, undefined)
  assert.deepEqual(await client.call('a', { q: 1 }, 5000), { text: 'fact', isError: false })
  assert.equal(sent.at(-1).params._meta.maxChars, 5000)
  const refused = createMcpClient(async () => new Response('', { status: 429 }), '/mcp', 'x')
  await assert.rejects(refused.call('a', {}, 10), code('busy'))
})

test('only the end of the free calls of the day asks for an account', () => {
  const error = text => ({ text, isError: true })
  // The words of services/publicApi/routes.ts and mcp.ts.
  assert.ok(asksForAccount(error('The 40 free calls of today are used. Tell the person that a free account at https://x/developers gives a key with 5000 calls a day.')))
  assert.ok(!asksForAccount(error('get_my_vault needs an account. Get a free key at https://x/developers.')))
  assert.ok(!asksForAccount(error('Too many calls in one minute. Wait 20 seconds.')))
  assert.ok(!asksForAccount(error('No item with that slug.')))
  // A guide may talk about it. That is an answer, not a refusal.
  assert.ok(!asksForAccount({ text: 'The free calls end and you need an account.', isError: false }))
})

test('Puter gets its own shape and its errors are read', () => {
  const [message] = forPuter([{ ...wants('1', '{"q":"x"}'), content: 'Looking' }], 'gemini-3.8-flash')
  const blocks = message.content
  assert.deepEqual(blocks.map(b => b.type), ['text', 'tool_use'])
  assert.deepEqual(blocks[1].input, { q: 'x' })
  assert.equal(blocks[1].extra_content.google.thought_signature, PLACEHOLDER_SIGNATURE)
  assert.equal(forPuter([wants('1')], 'gpt-5.6-luna')[0].content[0].extra_content, undefined)
  assert.equal(puterFailure({ error: { code: 'insufficient_funds' } }).code, 'credit')
  assert.equal(puterFailure({ status: 401, message: 'Unauthorized' }).code, 'session')
  assert.equal(puterFailure({ message: 'All upstream providers failed' }).code, 'model')
  assert.equal(puterFailure('?').code, 'failed')
})

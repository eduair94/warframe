import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import * as h3 from 'h3'

const SWAP = fileURLToPath(new URL('./swap-build.sh', import.meta.url))
const posix = path => path.replaceAll('\\', '/')

async function build(app, folder, id) {
  await mkdir(join(app, folder, 'server'), { recursive: true })
  await mkdir(join(app, folder, 'public/_nuxt'), { recursive: true })
  await writeFile(join(app, folder, 'server/index.mjs'), id)
  await writeFile(join(app, folder, 'public/_nuxt', `${id}.js`), id)
}
const swap = app => execFileSync('bash', [posix(SWAP), posix(app)], { stdio: 'pipe' })
const live = app => readFile(join(app, '.output/server/index.mjs'), 'utf8')

test('a finished build replaces the live one, and the last one is kept', async () => {
  const app = await mkdtemp(join(tmpdir(), 'swap build '))
  try {
    await build(app, '.output-next', 'first')
    swap(app) // a new server has no live build yet
    assert.equal(await live(app), 'first')
    for (const id of ['second', 'third']) {
      await build(app, '.output-next', id)
      swap(app)
    }
    assert.equal(await live(app), 'third')
    assert.equal(await readFile(join(app, '.output-previous/server/index.mjs'), 'utf8'), 'second')
    assert.equal(existsSync(join(app, '.output-next')), false)
  } finally { await rm(app, { recursive: true, force: true }) }
})

test('the server that is leaving keeps its scripts, for one deploy only', async () => {
  const app = await mkdtemp(join(tmpdir(), 'swap build '))
  const has = id => existsSync(join(app, '.output/public/_nuxt', `${id}.js`))
  try {
    await build(app, '.output', 'first') // made before the list existed
    await mkdir(join(app, '.output/public/_nuxt/builds'), { recursive: true })
    await writeFile(join(app, '.output/public/_nuxt/builds/a.json'), 'old')
    await writeFile(join(app, '.output/public/_nuxt/same.js'), 'old')
    await build(app, '.output-next', 'second')
    await writeFile(join(app, '.output-next/public/_nuxt/same.js'), 'new')
    swap(app)
    assert.deepEqual([has('first'), has('second')], [true, true])
    assert.ok(existsSync(join(app, '.output/public/_nuxt/builds/a.json')))
    assert.equal(await readFile(join(app, '.output/public/_nuxt/same.js'), 'utf8'), 'new')
    await build(app, '.output-next', 'third')
    swap(app)
    assert.deepEqual([has('first'), has('second'), has('third')], [false, true, true])
  } finally { await rm(app, { recursive: true, force: true }) }
})

test('scripts that cannot be carried over do not stop the deploy', async () => {
  const app = await mkdtemp(join(tmpdir(), 'swap build '))
  try {
    await build(app, '.output', 'first')
    await writeFile(join(app, '.output/.own-files'), './gone.js\n./first.js\n')
    await build(app, '.output-next', 'second')
    swap(app)
    assert.equal(await live(app), 'second')
    assert.ok(existsSync(join(app, '.output/public/_nuxt/second.js')))
  } finally { await rm(app, { recursive: true, force: true }) }
})

test('a missing or half-made build never touches the live one', async () => {
  const app = await mkdtemp(join(tmpdir(), 'swap build '))
  try {
    await build(app, '.output', 'live')
    assert.throws(() => swap(app), /the live one stays/)
    await build(app, '.output-next', 'half')
    await rm(join(app, '.output-next/public/_nuxt/half.js'))
    assert.throws(() => swap(app), /the live one stays/)
    assert.equal(await live(app), 'live')
  } finally { await rm(app, { recursive: true, force: true }) }
})

test('the deploy builds aside and swaps right before the restart', async () => {
  const workflow = await readFile(new URL('../../.github/workflows/deploy.yml', import.meta.url), 'utf8')
  const steps = ['NUXT_BUILD_OUTPUT=.output-next npm run build', 'bash app/scripts/swap-build.sh', 'pm2 reload ecosystem.config.js']
  const at = steps.map(step => workflow.indexOf(step))
  assert.ok(at[0] > 0 && at[0] < at[1] && at[1] < at[2], String(at))
})

test('pages are never stored by the browser, and an answered proxy response is left alone', async () => {
  let hook
  Object.assign(globalThis, { defineNitroPlugin: setup => setup({ hooks: { hook: (_, fn) => { hook = fn } } }), getResponseHeader: h3.getResponseHeader, setResponseHeader: h3.setResponseHeader })
  await import('../server/plugins/html-no-cache.ts')
  const errors = []
  const app = h3.createApp({ onBeforeResponse: event => hook(event), onError: error => { errors.push(error.message) } })
  app.use('/page', h3.eventHandler(event => { h3.setResponseHeader(event, 'content-type', 'text/html'); return '<p>page</p>' }))
  app.use('/live-io', h3.eventHandler(event => h3.proxyRequest(event, `http://127.0.0.1:${server.address().port}/page`)))
  const server = createServer(h3.toNodeListener(app))
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    for (const path of ['/page', '/live-io/']) {
      const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`)
      assert.equal(await response.text(), '<p>page</p>')
      assert.equal(response.headers.get('cache-control'), 'no-cache, must-revalidate')
    }
    assert.deepEqual(errors, [])
  } finally { server.closeAllConnections(); server.close() }
})

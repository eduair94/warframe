import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const css = read('app/assets/mdi-subset.css')
const names = text => new Set([...text.matchAll(/\.(mdi-[a-z0-9-]+)::before/g)].map(match => match[1]))

test('every icon the site names is in its font (npm run icons:subset)', () => {
  const all = names(read('node_modules/@mdi/font/css/materialdesignicons.css')), ours = names(css), missing = new Set()
  for (const dir of ['app', 'i18n'])
    for (const file of readdirSync(new URL(`../${dir}/`, import.meta.url), { recursive: true }))
      if (/\.(vue|ts|json)$/.test(file))
        for (const [name] of read(`${dir}/${file}`).matchAll(/\bmdi-[a-z0-9-]+/g))
          if (all.has(name) && !ours.has(name)) missing.add(name)
  assert.deepEqual([...missing], [])
})

test('a new set of icons has a new address, as browsers keep the font for a year', () => {
  const font = readFileSync(new URL('../public/fonts/mdi-subset.woff2', import.meta.url))
  assert.match(css, new RegExp(`mdi-subset\\.woff2\\?v=${createHash('sha256').update(font).digest('hex').slice(0, 8)}"`))
})

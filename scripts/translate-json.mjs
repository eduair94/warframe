#!/usr/bin/env node
// Generic content translator: walk a JSON file, collect every string leaf whose
// IMMEDIATE key is in the --keys allowlist (arrays-of-strings under such a key are
// translated element-wise), translate that flat array with the Claude CLI (plan login), reinject into a
// deep clone. Keys not in the allowlist (slug, url, name, icon, tier, …) are left
// untouched, so identifiers and proper nouns never drift.
//
//   node scripts/translate-json.mjs <input.json> <outDir> --keys blurb,oneLiner,pros [--locales es,fr] [--force]
// Writes <outDir>/<locale>.json for every locale.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { translateNumbered } from './lib/claude-engine.mjs'
import { glossaryRules } from './lib/game-glossary.mjs'

const LANGS = {
  es: 'Spanish', pt: 'Brazilian Portuguese', de: 'German', fr: 'French', ru: 'Russian',
  ko: 'Korean', ja: 'Japanese', 'zh-hans': 'Simplified Chinese', 'zh-hant': 'Traditional Chinese',
  pl: 'Polish', it: 'Italian', uk: 'Ukrainian',
}
const argv = process.argv.slice(2)
const positional = argv.filter((a) => !a.startsWith('--') && argv[argv.indexOf(a) - 1] !== '--keys' && argv[argv.indexOf(a) - 1] !== '--locales')
const IN = positional[0]
const OUT_DIR = positional[1]
const arg = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined }
const FORCE = argv.includes('--force')
const KEYS = new Set((arg('--keys') || '').split(',').map((s) => s.trim()).filter(Boolean))
const ONLY = (arg('--locales') || '').split(',').map((s) => s.trim()).filter(Boolean)
const LOCALES = ONLY.length ? ONLY : Object.keys(LANGS)

function collect(node, strings, setters) {
  if (Array.isArray(node)) {
    for (const item of node) collect(item, strings, setters)
  } else if (node && typeof node === 'object') {
    for (const key of Object.keys(node)) {
      const v = node[key]
      if (KEYS.has(key)) {
        if (typeof v === 'string' && v.trim()) { strings.push(v); setters.push((s) => { node[key] = s }) }
        else if (Array.isArray(v)) v.forEach((el, i) => { if (typeof el === 'string' && el.trim()) { strings.push(el); setters.push((s) => { v[i] = s }) } })
      }
      if (v && typeof v === 'object') collect(v, strings, setters)
    }
  }
}

// Chunk large string sets so one call stays reasonable.
function chunk(arr, n) { const out = []; for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n)); return out }

const linksOf = (text) => [...text.matchAll(/\]\([^)]+\)/g)].map((match) => match[0]).sort().join()

async function translateAll(strings, loc) {
  const rules = [
    `Translate each text from English to ${LANGS[loc]}. Context: a Warframe (video game) tools/creators directory.`,
    `- Keep brand, tool, creator and website names in English.`,
    `- Preserve markdown links [text](/route): translate the visible text, keep the URL. Keep inline \`code\`, {placeholders}, numbers and URLs unchanged.`,
    `- "farm/farming" = grinding for loot (gaming sense), not agriculture.`,
    ...glossaryRules(loc),
  ]
  const out = []
  for (const part of chunk(strings, 80)) out.push(...await translateNumbered(rules, part, { accept: (source, text) => linksOf(source) === linksOf(text) }))
  return out
}

async function main() {
  if (!IN || !OUT_DIR || !KEYS.size) { console.error('usage: translate-json.mjs <in.json> <outDir> --keys a,b,c'); process.exit(1) }
  if (!existsSync(OUT_DIR)) mkdirSync(OUT_DIR, { recursive: true })
  const en = JSON.parse(readFileSync(IN, 'utf8'))

  let ok = 0, fail = 0
  const CONC = Number(process.env.TRANSLATE_CONCURRENCY || 4)
  let idx = 0
  const worker = async () => {
    while (idx < LOCALES.length) {
      const loc = LOCALES[idx++]
      const outPath = `${OUT_DIR}/${loc}.json`
      if (!FORCE && existsSync(outPath)) { console.log(`  skip ${loc}`); continue }
      try {
        const clone = JSON.parse(JSON.stringify(en))
        const strings = [], setters = []
        collect(clone, strings, setters)
        const out = await translateAll(strings, loc)
        setters.forEach((set, i) => set(typeof out[i] === 'string' ? out[i] : strings[i]))
        writeFileSync(outPath, JSON.stringify(clone, null, 2), 'utf8')
        ok++; console.log(`  ✓ ${loc} (${strings.length} strings)`)
      } catch (e) { fail++; console.error(`  ✗ ${loc}: ${e?.message || e}`) }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONC, LOCALES.length) }, worker))
  console.log(`translate-json[${OUT_DIR.split(/[\\/]/).pop()}]: ${ok} ok, ${fail} failed`)
  if (fail) process.exitCode = 2
}
main().catch((e) => { console.error('fatal', e); process.exit(1) })

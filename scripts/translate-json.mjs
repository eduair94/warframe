#!/usr/bin/env node
// Generic content translator: walk a JSON file, collect every string leaf whose
// IMMEDIATE key is in the --keys allowlist (arrays-of-strings under such a key are
// translated element-wise), translate that flat array with the Claude CLI (plan login), reinject into a
// deep clone. Keys not in the allowlist (slug, url, name, icon, tier, …) are left
// untouched, so identifiers and proper nouns never drift.
//
//   node scripts/translate-json.mjs <input.json> <outDir> --keys blurb,oneLiner,pros [--locales es,fr] [--force]
// Writes <outDir>/<locale>.json for every locale: only what is missing or still in English is translated, the rest is
// kept. A sentence rewritten in English keeps its old translation: use --force for that.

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

// Every text under a key of the allowlist, with the translation the previous run left in the same place. A key may
// name its parent list ("otherReviews.snippet"), so the quotes of another list keep their language.
function collect(node, before, parent, found) {
  // Entries are matched by position: when a list grew or shrank its old translations could be of another entry.
  const same = (list, old) => Array.isArray(old) && old.length === list.length ? old : undefined
  if (Array.isArray(node)) return node.forEach((item, i) => collect(item, same(node, before)?.[i], parent, found))
  if (!node || typeof node !== 'object') return
  for (const [key, value] of Object.entries(node)) {
    const listed = KEYS.has(key) || KEYS.has(`${parent}.${key}`)
    const add = (text, known, set) => { if (typeof text === 'string' && text.trim()) found.push({ text, known, set }) }
    if (listed && Array.isArray(value)) value.forEach((text, i) => add(text, same(value, before?.[key])?.[i], (translated) => { value[i] = translated }))
    else if (listed) add(value, before?.[key], (translated) => { node[key] = translated })
    if (value && typeof value === 'object') collect(value, before?.[key], key, found)
  }
}

// A sentence that is still the English one was never translated. A short text (a name) can be the same word.
const isTranslated = ({ text, known }) => typeof known === 'string' && (known !== text || text.split(' ').length < 5)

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
      try {
        const clone = JSON.parse(JSON.stringify(en))
        const found = []
        collect(clone, !FORCE && existsSync(outPath) ? JSON.parse(readFileSync(outPath, 'utf8')) : undefined, '', found)
        const missing = found.filter((entry) => !isTranslated(entry))
        const out = await translateAll(missing.map(({ text }) => text), loc)
        for (const entry of found) entry.set(entry.known ?? entry.text)
        missing.forEach((entry, i) => entry.set(out[i]))
        writeFileSync(outPath, JSON.stringify(clone, null, 2), 'utf8')
        ok++; console.log(`  ✓ ${loc} (${missing.length} of ${found.length} texts)`)
      } catch (e) { fail++; console.error(`  ✗ ${loc}: ${e?.message || e}`) }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONC, LOCALES.length) }, worker))
  console.log(`translate-json[${OUT_DIR.split(/[\\/]/).pop()}]: ${ok} ok, ${fail} failed`)
  if (fail) process.exitCode = 2
}
main().catch((e) => { console.error('fatal', e); process.exit(1) })

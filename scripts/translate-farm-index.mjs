#!/usr/bin/env node
// Translate the texts of the farm search (/guides/farming) into app/app/data/farmIndex.locales/<locale>.json:
// { texts: { "<English text>": "<translation>" } }. Aliases and links always come from
// app/app/data/guides/farmIndex.ts, and a text that changes there is shown in English until this runs again.
//
//   node scripts/translate-farm-index.mjs [--locales es,fr]
// Runs on the Claude CLI (plan login). Only the texts that are missing are translated.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { FARM_KIND_LABEL, FARM_TARGETS } from '../app/app/data/guides/farmIndex.ts'
import { translateNumbered } from './lib/claude-engine.mjs'
import { GLOSSARY, glossaryRules } from './lib/game-glossary.mjs'

const at = process.argv.indexOf('--locales')
const locales = at > 0 ? process.argv[at + 1].split(',') : Object.keys(GLOSSARY)
const sources = [...new Set([...Object.values(FARM_KIND_LABEL), ...FARM_TARGETS.flatMap((target) => [target.name, target.hint])])]

await Promise.all(locales.map(async (locale) => {
  const file = fileURLToPath(new URL(`../app/app/data/farmIndex.locales/${locale}.json`, import.meta.url))
  const known = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).texts ?? {} : {}
  const missing = sources.filter((text) => !known[text])
  if (missing.length) {
    const translated = await translateNumbered([
      `Translate each text from English to the language of the locale "${locale}". They are the names of resources of Warframe (video game) and one-line hints of where to get them, for a farming search.`,
      'A name is what a player of that language calls the thing and types in a search: use the official or usual word, and keep it in English only when those players do. Give the bare name, without a gloss.',
      '"Farm" means to grind for loot, never agriculture. Keep every number.',
      ...glossaryRules(locale),
    ], missing)
    missing.forEach((text, i) => { known[text] = translated[i] })
  }
  const texts = Object.fromEntries(sources.map((text) => [text, known[text]]))
  writeFileSync(file, JSON.stringify({ texts }, null, 2) + '\n')
  console.log(`${locale}: ${missing.length} translated`)
}))

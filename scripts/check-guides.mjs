#!/usr/bin/env node
// Offline editorial quality gate. Does not call a model or change review dates.
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { extractGuideJson, validateGuide, validateGuideLinks, translationNeedsRefresh } from './lib/guide-quality.mjs'

const directory = new URL('../app/app/data/guides/', import.meta.url)
const today = new Date().toISOString().slice(0, 10)
const maxAgeDays = 90
let checked = 0
let failures = 0
const due = []
const staleLocales = []
const locales = ['es', 'pt', 'de', 'fr', 'ru', 'ko', 'ja', 'zh-hans', 'zh-hant', 'pl', 'it', 'uk']
const pages = new URL('../app/app/pages/guides/', import.meta.url)
const targets = new Map(readdirSync(pages).filter(name => name.endsWith('.vue')).map(name => {
  const route = name === 'index.vue' ? '/guides' : `/guides/${name.slice(0, -4)}`
  const source = readFileSync(new URL(name, pages), 'utf8')
  return [route, new Set([...source.matchAll(/\sid=["']([^"']+)["']/g)].map(match => match[1]))]
}))
// Add ids emitted by the shared article renderer. Malformed data is reported
// by the normal validation pass below, rather than hiding that failure here.
for (const name of readdirSync(directory).filter(name => name.endsWith('.ts'))) {
  try {
    const guide = extractGuideJson(readFileSync(new URL(name, directory), 'utf8'))
    const ids = targets.get(`/guides/${guide.slug}`)
    if (!ids) continue
    for (const section of guide.sections ?? []) ids.add(section.id)
    if (guide.faqs?.length) ids.add('faq')
    if (guide.videos?.length) ids.add('videos')
  } catch { /* The validation pass below reports content errors. */ }
}
for (const name of readdirSync(directory).filter((file) => file.endsWith('.ts') && !['types.ts', 'registry.ts', 'farmIndex.ts'].includes(file))) {
  const slug = name.slice(0, -3)
  try {
    const guide = extractGuideJson(readFileSync(new URL(name, directory), 'utf8'))
    const errors = validateGuide(guide, slug, today)
    errors.push(...validateGuideLinks(guide, targets))
    if (!guide.sources?.length) errors.push(`${slug}: missing attribution sources`)
    if (errors.length) { errors.forEach((error) => console.error(error)); failures++ }
    const age = (Date.parse(today) - Date.parse(guide.updated || '')) / 86_400_000
    if (!Number.isFinite(age) || age >= maxAgeDays) due.push(`${slug} (${guide.updated || 'no review date'})`)
    const stale = locales.filter((locale) => {
      const path = new URL(`locales/${slug}.${locale}.json`, directory)
      return !existsSync(path) || translationNeedsRefresh(guide, JSON.parse(readFileSync(path, 'utf8')))
    })
    if (stale.length) staleLocales.push(`${slug}: ${stale.join(',')}`)
    checked++
  } catch (error) { console.error(`${slug}: ${error.message}`); failures++ }
}
if (!checked) { console.error(`No guides found in ${fileURLToPath(directory)}`); failures++ }
console.log(`guides:check: ${checked} guides checked, ${failures} failure(s).`)
if (due.length) console.warn(`Review queue (${maxAgeDays}+ days; dates unchanged): ${due.join(', ')}`)
if (staleLocales.length) console.warn(`Translation follow-up (missing snapshot, changed review date, structure or destinations):\n  ${staleLocales.join('\n  ')}\nRun node scripts/translate-guides.mjs --slug <slug> to update these snapshots.`)
if (failures) process.exitCode = 1

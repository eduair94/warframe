#!/usr/bin/env node
// Builds services/baro/history.json: what Baro Ki'Teer has sold on each visit, and at what cost.
//
//   node scripts/build-baro-history.mjs <saved page of Module:Baro/data> <folder with WFCD json files>
//
// Run by hand, once in a while: the API records every new visit by itself (services/baro/BaroService.ts), so this file
// only has to hold the past. The page is https://wiki.warframe.com/w/Module:Baro/data, saved from a browser: only its
// facts are kept (names, costs, dates), and /baro credits the wiki. Names of the game's paths and pictures come from
// https://github.com/WFCD/warframe-items (data/json: Gear, Glyphs, Melee, Misc, Mods, Primary, Secondary, Quests,
// Relics, Resources, Sigils, Skins, SentinelWeapons, Sentinels, Arch-Gun, Arch-Melee, Pets).
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const [page, itemsDir] = process.argv.slice(2)
if (!page || !itemsDir) {
  console.error('usage: build-baro-history.mjs <page.html> <wfcd json folder>')
  process.exit(1)
}

const ENTITIES = { quot: '"', '#39': "'", '#039': "'", lt: '<', gt: '>', '#160': ' ', nbsp: ' ', amp: '&' }
function luaOf(html) {
  const start = html.lastIndexOf('<pre>-- Notes')
  if (start < 0) throw new Error('The page has no data table')
  return html
    .slice(start + 5, html.indexOf('</pre>', start))
    .replace(/<[^>]+>/g, '')
    .replace(/&(quot|#0?39|lt|gt|#160|nbsp|amp);/g, (_, name) => ENTITIES[name])
}

/** Reads the literal of a Lua table: strings, numbers, booleans and nested tables are all it holds. */
function readLua(text) {
  let i = text.search(/^return/m) + 6
  const skip = () => {
    for (;;) {
      while (/\s/.test(text[i])) i++
      if (!text.startsWith('--', i)) return
      while (i < text.length && text[i] !== '\n') i++
    }
  }
  const string = (quote) => {
    let out = ''
    i++
    while (text[i] !== quote) {
      if (text[i] === '\\') i++
      out += text[i++]
    }
    i++
    return out
  }
  const table = () => {
    const list = []
    const map = {}
    i++
    for (;;) {
      skip()
      if (text[i] === '}') break
      let key
      if (text[i] === '[') {
        i++
        key = value()
        skip()
        i++
        skip()
        i++
      } else {
        const name = /^([A-Za-z_]\w*)\s*=(?!=)/.exec(text.slice(i, i + 80))
        if (name) {
          key = name[1]
          i += name[0].length
        }
      }
      const entry = value()
      if (key === undefined) list.push(entry)
      else map[key] = entry
      skip()
      if (text[i] === ',' || text[i] === ';') i++
    }
    i++
    return Object.keys(map).length ? map : list
  }
  function value() {
    skip()
    if (text[i] === '{') return table()
    if (text[i] === '"' || text[i] === "'") return string(text[i])
    const word = /^[\w.+-]+/.exec(text.slice(i, i + 40))[0]
    i += word.length
    return word === 'true' ? true : word === 'false' ? false : word === 'nil' ? null : Number(word)
  }
  return value()
}

const plain = (name) => name.toLowerCase().replace(/[’`]/g, "'").replace(/[^a-z0-9']+/g, ' ').trim()
/** The same shape as a warframe.market slug, so an item that is traded shares its slug. */
const slugOf = (name) => name.toLowerCase().replace(/['’.,()]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')

const KINDS = [
  [/mod/i, 'mod'],
  [/^weapon|^sentinel$/i, 'weapon'],
  [/relic/i, 'relic'],
  [/cosmetic|palette|emote/i, 'cosmetic'],
  [/decoration|glyph|somachord|captura/i, 'decoration'],
]
const kindOf = (type) => (KINDS.find(([test]) => test.test(type)) ?? [null, 'other'])[1]

const table = readLua(luaOf(readFileSync(page, 'utf8')))
const known = new Map()
for (const file of readdirSync(itemsDir)) {
  for (const item of JSON.parse(readFileSync(join(itemsDir, file), 'utf8'))) {
    // A song or a picture can carry the name of a mod: what can be traded wins.
    const key = plain(item.name || '')
    if (key && (!known.has(key) || (item.tradable && !known.get(key).tradable))) known.set(key, item)
  }
}

const entries = [...Object.values(table.ExtraItems), ...Object.values(table.Items)]
const datesOf = (item) => [...new Set([...(item.OfferingDates ?? []), ...(item.PcOfferingDates ?? [])])].sort()
const visits = [...new Set(entries.flatMap(datesOf))].sort()
const at = new Map(visits.map((date, index) => [date, index]))
const items = entries
  .map((item) => {
    const match = known.get(plain(item.Name)) ?? known.get(plain(item.Name.replace(/ Relic$/, ' Intact')))
    return {
      name: item.Name,
      slug: slugOf(item.Name),
      kind: kindOf(item.Type),
      ducats: item.DucatCost ?? 0,
      credits: Math.floor(item.CreditCost ?? 0),
      ...(match ? { path: match.uniqueName, image: match.imageName } : {}),
      ...(item.IsAlways ? { always: true } : {}),
      ...(item.IsSeasonal ? { seasonal: true } : {}),
      ...(item.IsDiscontinued ? { retired: true } : {}),
      visits: datesOf(item).map((date) => at.get(date)),
    }
  })
  .sort((a, b) => (a.slug < b.slug ? -1 : 1))

const repeated = items.filter((item, index) => items[index - 1]?.slug === item.slug)
if (repeated.length) throw new Error(`Repeated slugs: ${repeated.map((item) => item.slug).join(', ')}`)

const out = resolve(dirname(fileURLToPath(import.meta.url)), '../services/baro/history.json')
writeFileSync(
  out,
  `{\n"visits": ${JSON.stringify(visits)},\n"items": [\n${items.map((item) => JSON.stringify(item)).join(',\n')}\n]\n}\n`,
)
console.log(`${items.length} items, ${visits.length} visits up to ${visits.at(-1)}`)

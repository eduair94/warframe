import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { test } from 'node:test'
import { parse } from '@vue/compiler-sfc'
import { createI18n } from 'vue-i18n'
import { compile, declarations, locales } from './helpers/locale-routing.mjs'
import itemTags from '../i18n/messages/itemTags.ts'
import formaRelics from '../i18n/messages/formaRelics.ts'
import guidesChrome from '../i18n/messages/guidesChrome.ts'
import { hasEveryWord } from '../app/utils/text-search.ts'
import { FAQS } from '../app/data/faq.ts'
import { CREATORS } from '../app/data/creators.ts'
import { FARM_KIND_LABEL, FARM_TARGETS } from '../app/data/guides/farmIndex.ts'
import { translateNumbered } from '../../scripts/lib/claude-engine.mjs'

const root = new URL('../', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')

// The options the site runs with, its plural rules included.
const options = { exports: {}, defineI18nConfig: factory => factory() }
runInNewContext(compile(read('i18n/i18n.config.ts')), options)
const i18nFor = (locale, messages) => createI18n({ ...options.exports.default, locale, messages: { [locale]: messages } }).global

function tagNameIn(locale) {
  const context = { exports: {}, useI18n: () => i18nFor(locale, itemTags[locale]) }
  runInNewContext(compile(declarations(read('app/composables/useItemTag.ts'), ['useItemTag'])), context)
  return context.exports.useItemTag().tagName
}

test('a tag is read in the language of the visitor, and a proper name keeps its own', () => {
  assert.equal(tagNameIn('en')('arcane_enhancement'), 'Arcane Enhancement')
  assert.equal(tagNameIn('ru')('relic'), 'Реликвия')
  assert.equal(tagNameIn('zh-hans')('relic'), '遗物')
  assert.equal(tagNameIn('es')('twin_basolk'), 'Twin Basolk')
  assert.equal(tagNameIn('es')(undefined), '')
  for (const locale of locales) assert.deepEqual(Object.keys(itemTags[locale].itemTags), Object.keys(itemTags.en.itemTags), locale)
})

test('Slavic counts take their own form, the other languages keep two', () => {
  const count = (locale, n) => i18nFor(locale, formaRelics[locale]).t('formaRelics.count', { n }, n)
  assert.deepEqual([1, 2, 5, 11, 21, 22, 112].map(n => count('ru', n).split(' ')[1]),
    ['реликвия', 'реликвии', 'реликвий', 'реликвий', 'реликвия', 'реликвии', 'реликвий'])
  assert.deepEqual([1, 3, 12, 21].map(n => count('pl', n).split(' ')[1]), ['relikt', 'relikty', 'reliktów', 'reliktów'])
  assert.deepEqual([0, 1, 2].map(n => count('es', n)), ['0 reliquias', '1 reliquia', '2 reliquias'])
  // A text that still has two forms keeps the rule it had.
  assert.equal(i18nFor('ru', { mods: '{n} мод | {n} модов' }).t('mods', { n: 3 }, 3), '3 модов')
})

test('every count of the site has the plural forms of its language', async () => {
  const texts = (node, path = '') => Object.entries(node).flatMap(([key, value]) =>
    typeof value === 'object' && value ? texts(value, `${path}.${key}`) : [[`${path}.${key}`, value]])
  const wrong = []
  let counts = 0
  for (const name of readdirSync(new URL('i18n/messages/', root))) {
    const { default: module } = await import(new URL(`i18n/messages/${name}`, root))
    const plurals = texts(module.en).filter(([, text]) => typeof text === 'string' && text.includes(' | ')).map(([path]) => path)
    counts += plurals.length
    for (const locale of locales) {
      const own = Object.fromEntries(texts(module[locale]))
      const forms = ['ru', 'uk', 'pl'].includes(locale) ? 3 : 2
      for (const path of plurals) if (own[path]?.split(' | ').length !== forms) wrong.push(`${name} ${locale}${path}`)
    }
  }
  assert.ok(counts > 25)
  assert.deepEqual(wrong, [])
})

const FOREIGN = locales.filter(locale => locale !== 'en')

async function farmIndexIn(locale) {
  const context = { exports: {}, farmOverrides: {}, pick: async () => JSON.parse(read(`app/data/farmIndex.locales/${locale}.json`)) }
  runInNewContext(compile(declarations(read('app/composables/useLocalizedContent.ts'), ['useLocalizedFarmIndex'])), context)
  return JSON.parse(JSON.stringify(await context.exports.useLocalizedFarmIndex({ targets: FARM_TARGETS, kinds: FARM_KIND_LABEL })))
}

test('the farm search keeps the links of the English index, and shows its own names and hints', async () => {
  for (const locale of FOREIGN) {
    const { targets } = await farmIndexIn(locale)
    const stored = JSON.parse(read(`app/data/farmIndex.locales/${locale}.json`)).texts
    for (const [i, target] of targets.entries()) {
      const source = FARM_TARGETS[i]
      assert.deepEqual([target.route, target.guide, target.kind], [source.route, source.guide, source.kind])
      assert.equal(target.name, stored[source.name], `${locale}: ${source.name}`)
      assert.notEqual(target.hint, source.hint, `${locale}: ${source.hint}`)
    }
  }
})

// The same text the page searches in.
const searchFarmTargets = (targets, query) => targets.filter(target => hasEveryWord([target.name, ...(target.aliases ?? []), target.hint].join(' ').toLowerCase(), query))

test('the examples the FAQ suggests to search do find answers', () => {
  for (const locale of FOREIGN) {
    const { faqs } = JSON.parse(read(`app/data/faq.locales/${locale}.json`))
    assert.equal(faqs.length, FAQS.length)
    const examples = [...guidesChrome[locale].faq.searchPlaceholder.matchAll(/[«„“"「『](.+?)[»“”"」』]/g)].map(match => match[1].trim())
    assert.equal(examples.length, 3, locale)
    for (const example of examples) {
      assert.ok(faqs.some(({ q, a }, i) => hasEveryWord([q, a, FAQS[i].q, FAQS[i].a].join(' ').toLowerCase(), example)), `${locale}: ${example}`)
    }
  }
})

test('the farm search finds a resource by its own name and by the English one', async () => {
  const found = async (locale, query) => searchFarmTargets((await farmIndexIn(locale)).targets, query).map(target => target.guide)
  assert.ok((await found('es', 'platino')).includes('platinum'))
  assert.ok((await found('es', 'argón')).length)
  assert.ok((await found('es', 'prime partes')).length, 'the words in any order')
  assert.ok((await found('uk', 'репутація')).length)
  assert.ok((await found('zh-hans', '赋能')).includes('arcanes'))
  for (const locale of FOREIGN) {
    const { targets } = await farmIndexIn(locale)
    for (const { name, route } of FARM_TARGETS) assert.ok(searchFarmTargets(targets, name).some(target => target.route === route), `${locale}: ${name}`)
  }
})

test('every tool of the directory is described in every language', () => {
  const en = JSON.parse(read('app/data/tools.research.json'))
  const sentences = tool => [tool.oneLiner, tool.overview, tool.bestFor, tool.sentimentSummary, tool.tierReason, tool.safety?.notes,
    ...(tool.keyFeatures ?? []), ...(tool.pros ?? []), ...(tool.cons ?? []), ...(tool.otherReviews ?? []).map(review => review.snippet)]
  for (const locale of FOREIGN) {
    const own = JSON.parse(read(`app/data/tools.research.locales/${locale}.json`))
    assert.deepEqual(Object.keys(en).filter(slug => !own[slug]), [], locale)
    const english = Object.keys(en).flatMap(slug => sentences(en[slug]).filter((text, i) => text?.split(' ').length > 6 && sentences(own[slug])[i] === text).map(text => `${slug}: ${text}`))
    assert.deepEqual(english, [], locale)
  }
})

test('every tag of a creator has a name in every language', () => {
  const tags = new Set(CREATORS.flatMap(creator => creator.tags))
  for (const locale of locales) for (const tag of tags) assert.ok(guidesChrome[locale].creatorTags[tag.replace(' ', '')], `${locale}: ${tag}`)
})

// Text written in the template reaches every visitor in English. Names and examples may stay.
const NAMES = /^(?:Tenno|Ledger|Tenno Ledger|tennoledger\.com|Trustpilot|GitHub|Eduardo Airaudo|Forma|Prime|REST|MCP|OpenAPI 3\.1|Warframe|WARFRAME Wiki|Baro Ki'Teer|Endo\/p|r\/Warframe|warframe\.market|Prime Resurgence|Warframe\.com · Prime Resurgence)$/
const SIGNED = /^(?:Made with|thinking about you T)$/ // the signature of the footer, as its author wrote it

test('no page or component carries a fixed English sentence', () => {
  const files = readdirSync(new URL('app/', root), { recursive: true }).map(String).filter(name => name.endsWith('.vue') && !name.includes('OgImage'))
  assert.ok(files.length > 90)
  const fixed = []
  for (const name of files) {
    const { template } = parse(read('app/' + name.replaceAll('\\', '/'))).descriptor
    const walk = node => {
      if (node.type === 2 && !/^mdi-/.test(node.content.trim())) {
        const text = node.content.trim().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}.%]+$/gu, '').replace(/\s+/g, ' ')
        if (/[A-Za-z]{3,}/.test(text) && !NAMES.test(text) && !(name.includes('SiteFooter') && SIGNED.test(text))) fixed.push(`${name}: ${text}`)
      }
      for (const child of [...(node.children ?? []), ...(node.branches ?? [])]) if (typeof child === 'object') walk(child)
    }
    if (template?.ast) walk(template.ast)
  }
  assert.deepEqual(fixed, [])
})

test('a text lost by the translator is asked for again, and never moves the ones after it', async () => {
  const asked = []
  const ask = async prompt => {
    const input = JSON.parse(prompt.slice(prompt.lastIndexOf('Input:') + 6))
    asked.push(Object.keys(input))
    const answer = Object.fromEntries(Object.entries(input).map(([number, text]) => [number, text.toUpperCase()]))
    if (asked.length === 1) { delete answer[2]; answer[3] = 'lost the {price}' }
    return 'Here it is:\n```json\n' + JSON.stringify(answer) + '\n```'
  }
  const accept = (source, text) => source.includes('{') === text.includes('{')
  assert.deepEqual(await translateNumbered([], ['one', 'two', 'three', 'four'], { ask, accept }), ['ONE', 'TWO', 'THREE', 'FOUR'])
  assert.deepEqual(asked, [['1', '2', '3', '4'], ['2', '3']])
  await assert.rejects(translateNumbered([], ['one'], { ask: async () => '{}' }), /1 of 1 texts came back missing/)
})

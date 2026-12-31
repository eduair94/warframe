import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { compileTemplate, parse } from '@vue/compiler-sfc'
import { tsImport } from 'tsx/esm/api'
import ts from 'typescript'
import * as vue from 'vue'
import * as renderer from 'vue/server-renderer'
import { createI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import { compile, createLocalizedRouting, declarations, locales } from './helpers/locale-routing.mjs'
import sets from '../i18n/messages/setDetail.ts'
import relics from '../i18n/messages/relicDetail.ts'
import ledger from '../i18n/messages/relicLedger.ts'
import values from '../i18n/messages/relicsValue.ts'
import foundry from '../i18n/messages/foundry.ts'

const { resolveSeo, prettifySlug } = await tsImport('../app/utils/seo.ts', import.meta.url)
const valuation = await readFile(new URL('../app/composables/useRelicValue.ts', import.meta.url), 'utf8')
const relicContext = { exports: {} }
runInNewContext(compile(declarations(valuation, ['RELIC_CHANCES', 'RARITY_ANCHORS', 'trueRarity'])), relicContext)
const { RELIC_CHANCES, trueRarity } = relicContext.exports
const messages = Object.fromEntries(locales.map(code => [code, {
  ...sets[code], ...relics[code], ...ledger[code], ...values[code], ...foundry[code],
}]))
const i18n = createI18n({ legacy: false, locale: 'en', messages })
const { t, locale } = i18n.global

test('market pages describe the item and its platinum value without claiming a retail offer', async () => {
  const source = await readFile(new URL('../app/composables/useMarketItemLd.ts', import.meta.url), 'utf8')
  const route = { path: '' }
  let render
  const context = {
    exports: {}, toValue: vue.toValue, useRoute: () => route,
    useSiteOrigin: () => 'https://tennoledger.com', useHead: fn => { render = fn },
  }
  runInNewContext(compile(source), context)
  const name = vue.ref('')
  const plat = vue.ref()
  context.exports.useMarketItemLd({ name, description: () => name.value + ' details', plat, platLabel: 'Platinum', image: 'https://example.org/item.webp' })
  assert.equal(render().script, undefined)

  for (const [path, item] of [
    ['/set/ash_prime_set', 'Ash Prime Set'],
    ['/es/relic/axi_a1_relic', 'Reliquia Axi A1'],
    ['/baro/primed_continuity', 'Primed Continuity'],
  ]) {
    route.path = path
    name.value = item
    plat.value = 12.345
    const node = JSON.parse(render().script[0].innerHTML)
    assert.equal(node['@type'], 'ItemPage')
    assert.equal(node.name, item)
    assert.equal(node.url, 'https://tennoledger.com' + path)
    assert.equal(node.description, item + ' details')
    assert.equal(node.image, 'https://example.org/item.webp')
    assert.deepEqual(node.mentions, { '@type': 'PropertyValue', name: 'Platinum', value: 12.35 })
    for (const key of ['offers', 'review', 'aggregateRating']) assert.equal(node[key], undefined)
    plat.value = undefined
    assert.equal(JSON.parse(render().script[0].innerHTML).mentions, undefined)
  }
})

async function page(filename) {
  const result = parse(await readFile(new URL('../app/pages/' + filename + '.vue', import.meta.url), 'utf8'))
  assert.deepEqual(result.errors, [])
  return result.descriptor
}

// Execute the page's own setup calculations and the title/description getters
// supplied to useSeoPage, including locale and slug changes on an existing page.
async function entity(filename, names, data) {
  const script = (await page(filename)).scriptSetup.content
  const file = ts.createSourceFile(filename + '.ts', script, ts.ScriptTarget.Latest, true)
  const call = file.statements.find(node => ts.isExpressionStatement(node) &&
    ts.isCallExpression(node.expression) && node.expression.expression.getText(file) === 'useSeoPage')
  assert.ok(call)
  const route = vue.reactive({ params: {} })
  const localName = (_, slug, name) => locale.value === 'es' && data.translations?.[slug] || name
  let meta
  const context = {
    ...data, route, computed: vue.computed, locale, t, resolveSeo, prettifySlug, trueRarity, RELIC_CHANCES,
    localName, localItemName: item => localName('items', item.url_name, item.item_name),
    useSeoPage: input => { meta = input },
  }
  runInNewContext(compile(declarations(script, names) + '\n' + call.getText(file)), context)
  return params => {
    route.params = params
    return { title: meta.title(), description: meta.description() }
  }
}

test('localized catalogues and entity snippets follow route and locale, with real rewards and odds', async () => {
  const set = await entity('set/[[set]]', ['setSlug', 'setName', 'setSeo'], {
    translations: { ash_prime_set: 'Conjunto Ash Prime' },
  })
  const relic = vue.ref({ rewards: [
    { item_name: 'Common', chance: 25.33, rarity: 'Rare' },
    { item_name: 'Ash Prime Systems', chance: 2, rarity: 'Common', url_name: 'systems' },
  ] })
  const item = await entity('relic/[[relic]]', ['relicSlug', 'relicName', 'localizedRelicName', 'relicSeo'], {
    relic, translations: { lith_a1_relic: 'Reliquia Lith A1', systems: 'Sistemas de Ash Prime' },
  })
  const detail = vue.ref({
    location: 'Example', planet: 'Earth', gameMode: 'Normal',
    node: { missionType: 'Defense', faction: 'Grineer', minLevel: 1, maxLevel: 3, steelPath: { minLevel: 101, maxLevel: 103 } },
    rotations: [{ rotation: 'A', rewards: [] }, { rotation: 'C', rewards: [{ itemName: 'Lith A1', chance: 7.42 }] }],
  })
  const mission = await entity('mission/[[slug]]', ['slug', 'missionHub', 'missionSeo', 'fmtChance'], { detail })
  for (const code of locales) {
    locale.value = code
    for (const [path, render] of [['/set', set], ['/relic', item], ['/mission', mission]]) {
      assert.deepEqual(render({}), resolveSeo(path, code))
    }
    assert.doesNotMatch(JSON.stringify(mission({})), /levels|niveles|níveis|faction|facción|facção/i)
    const name = code === 'es' ? 'Conjunto Ash Prime' : 'Ash Prime Set'
    const priced = set({ set: 'ash_prime_set' })
    assert.ok(priced.title.startsWith(t('setDetail.h1WithName', { name })))
    assert.ok(priced.description.includes(name))
    const drop = item({ relic: 'lith_a1_relic' })
    assert.ok(drop.title.includes(code === 'es' ? 'Reliquia Lith A1' : 'Lith A1 Relic'))
    assert.doesNotMatch(drop.title, /Relic Relic/)
    assert.ok(drop.description.includes(code === 'es' ? 'Sistemas de Ash Prime' : 'Ash Prime Systems'))
    assert.match(drop.description, /2%.*10%/)
    const node = mission({ slug: 'earth-example' })
    assert.ok(node.title.includes(t('relicsValue.dialog.footer.dropTable')))
    assert.match(node.description, /101–103.*C: Lith A1 \(7\.42%\)/)
  }
  relic.value = { rewards: [] }
  assert.doesNotMatch(item({ relic: 'lith_b1_relic' }).description, /Ash Prime|undefined/)
})

test('foundry SSR lists only public category counts and links to the localized mastery guide', async () => {
  const descriptor = await page('foundry/[[tab]]')
  const fallback = descriptor.template.ast.children[0].children.find(node => node.tag === 'client-only')
    .children.find(node => node.tag === 'template')
  const source = fallback.children.map(node => node.loc.source).join('')
  const template = compileTemplate({ filename: 'foundry.vue', source, ssr: true, ssrCssVars: [], id: 'foundry' })
  assert.deepEqual(template.errors, [])
  const context = { exports: {}, require: name => name === 'vue' ? vue : renderer }
  runInNewContext(compile(template.code), context)
  const { router, localePath } = await createLocalizedRouting('es', ['/foundry', '/guides/mastery-rank'])
  locale.value = 'es'
  const bindings = { exports: {}, computed: vue.computed, locale, resolveSeo }
  runInNewContext(compile(declarations(descriptor.scriptSetup.content, ['CATEGORIES', 'masteryGuideTitle']) +
    '\nexports.scope = { CATEGORIES, masteryGuideTitle }'), bindings)
  const app = vue.createSSRApp({
    ssrRender: context.exports.ssrRender,
    setup: () => ({ ...bindings.exports.scope, t, localePath, tab: '', items: [{}], counts: { warframes: 123 } }),
  })
  app.use(i18n).use(router).component('NuxtLink', RouterLink)
  const html = await renderer.renderToString(app)
  assert.match(html, />123</)
  assert.match(html, /href="\/es\/guides\/mastery-rank"/)
  assert.ok(html.includes(resolveSeo('/guides/mastery-rank', 'es').title))
})

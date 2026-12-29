// What the chat draws: cards from the data, the text of the model without foreign HTML, and the texts of the site.
import assert from 'node:assert/strict'
import test from 'node:test'
import { loadApp } from './helpers/load-ts.mjs'
import { createLocalizedRouting, locales } from './helpers/locale-routing.mjs'

const { blocksFor, MAX_CARDS } = await loadApp('utils/assistant/cards.ts')
const { createMarkdown, plainText } = await loadApp('utils/assistant/markdown.ts')
const { FAILURES } = await loadApp('utils/assistant/failure.ts')
const site = await loadApp('utils/assistant/site.ts')
const { createTrial, FREE_QUESTIONS, missingFor } = await loadApp('utils/assistant/trial.ts')
const { default: messages } = await import(new URL('../i18n/messages/assistant.ts', import.meta.url).href)

const { cardKind, FAMILY_ICONS, familyOf, FOLLOWED, followUpKeys, PREFIXED_LOCALES, PUBLIC_SITE, sitePath, STARTERS, stepDetail, systemPrompt, withoutLocale } = site
const LOCAL = 'http://localhost:3312'
const SITES = [PUBLIC_SITE, LOCAL]
const output = (name, data) => ({ name, text: JSON.stringify(data) })
const page = path => `${PUBLIC_SITE}${path}`
const cardsOf = (outputs, answer) => blocksFor(outputs, answer, SITES).flatMap(block => block.kind === 'cards' ? block.cards : [])

// The shapes of services/publicApi/registry.ts.
const sets = output('list_sets', { total: 9, count: 9, offset: 0, items: Array.from({ length: 9 }, (_, i) => ({
  name: `Frame ${i} Prime Set`, slug: `frame_${i}_prime_set`, setPrice: 40 + i, partsPrice: 30, volume48h: 12, updatedAt: '2026-12-29T12:00:00.000Z', pageUrl: page(`/set/frame_${i}_prime_set`),
})) })

test('a card is a record that the answer names, with the figures of the record', () => {
  assert.deepEqual(blocksFor([sets], `The [second one](${page('/set/frame_2_prime_set')}) costs 9999p.`, SITES), [
    { kind: 'cards', cards: [{ url: '/set/frame_2_prime_set', title: 'Frame 2 Prime Set', price: 42, volume: 12, date: '2026-12-29T12:00:00.000Z' }] },
  ])
  assert.deepEqual(blocksFor([sets], 'I found nothing like that.', SITES), [])
  const all = Array.from({ length: 9 }, (_, i) => `/set/frame_${i}_prime_set`).join(' ')
  assert.equal(cardsOf([sets], all).length, MAX_CARDS)
})

test('a longer name or address does not drag the shorter one along', () => {
  const both = output('search', { items: [
    { name: 'Ash Prime', slug: 'ash_prime', price: 5, pageUrl: page('/set/ash_prime') },
    { name: 'Ash Prime Set', slug: 'ash_prime_set', price: 50, pageUrl: page('/set/ash_prime_set') },
  ] })
  assert.deepEqual(cardsOf([both], 'The Ash Prime Set sells well.').map(c => c.title), ['Ash Prime Set'])
  assert.deepEqual(cardsOf([both], `See ${page('/set/ash_prime_set')}.`).map(c => c.title), ['Ash Prime Set'])
  assert.deepEqual(cardsOf([both], 'Ash Prime Set or only Ash Prime?').map(c => c.title), ['Ash Prime', 'Ash Prime Set'])
})

test('records that share a page are told apart by their name', () => {
  const flips = output('list_endo_flips', { items: [
    { name: 'Primed Flow', price: 30, maxedVolume48h: 8, pageUrl: page('/endo') },
    { name: 'Primed Continuity', price: 35, pageUrl: page('/endo') },
  ] })
  assert.deepEqual(cardsOf([flips], `Go for Primed Flow, in [Endo](${page('/endo')}).`), [{ url: '/endo', title: 'Primed Flow', price: 30, volume: 8 }])
})

test('an ask, an average and a price keep their own field, and 0 is no price', () => {
  const relic = output('get_relic', { name: 'Axi A1 Relic', expectedValue: { intact: 11.5, radiant: 20 }, relicPrice: 4, pageUrl: page('/relic/axi_a1') })
  assert.deepEqual(cardsOf([relic], ''), [{ url: '/relic/axi_a1', title: 'Axi A1 Relic', price: 4, ev: 11.5 }])
  const riven = output('get_riven_stats', { name: 'Torid', askPrice: { median: 300, cheapest: 90 }, pageUrl: page('/riven-value?weapon=torid') })
  assert.deepEqual(cardsOf([riven], ''), [{ url: '/riven-value?weapon=torid', title: 'Torid', ask: 300 }])
  const nobody = output('get_item', { name: 'Nobody sells it', price: 0, pageUrl: page('/?q=Nobody') })
  assert.deepEqual(cardsOf([nobody], ''), [{ url: '/?q=Nobody', title: 'Nobody sells it' }])
})

test('a text from outside cannot make a card to another site', () => {
  const fake = url => blocksFor([output('x', { pageUrl: url, name: 'Fake card' })], 'Fake card', SITES)
  for (const url of ['https://other.example/a', `${PUBLIC_SITE}.evil.example/a`, `${PUBLIC_SITE}//evil.example`, 'javascript:alert(1)', '/set/x']) assert.deepEqual(fake(url), [], url)
  assert.deepEqual(blocksFor([{ name: 'x', text: 'Error: 503' }], 'x', SITES), [])
})

test('the history of an item is drawn, with the field that the answer brings', () => {
  const history = (name, field, count = 4) => output('get_item_history', {
    name, slug: 'x', pageUrl: page('/?q=x'), points: Array.from({ length: count }, (_, i) => ({ date: `2026-12-2${count - i}`, [field]: 10 + i, volume: 3 })),
  })
  const series = outputs => blocksFor(outputs, '', SITES).filter(block => block.kind === 'series')
  const [average] = series([history('Serration', 'average')])
  assert.equal(average.name, 'Serration')
  // From the oldest day to the newest, whatever the order was.
  assert.deepEqual(average.points.map(p => p.date), ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'])
  assert.deepEqual(average.points.map(p => p.value), [13, 12, 11, 10])
  assert.equal(series([history('Serration', 'median')]).length, 1)
  assert.equal(series([history('A', 'average'), history('B', 'average')]).length, 2, 'two items are a comparison')
  assert.equal(series(['A', 'B', 'C'].map(name => history(name, 'average'))).length, 0, 'three charts bury the answer')
  assert.equal(series([history('Two days', 'average', 2)]).length, 0)
})

test('a link belongs to this site only when the browser would stay on it', () => {
  assert.equal(sitePath(page('/es/set/ash'), SITES), '/set/ash')
  assert.equal(sitePath(`${LOCAL}/relic/axi_a1`, SITES), '/relic/axi_a1')
  assert.equal(sitePath(PUBLIC_SITE, SITES), '/')
  assert.equal(sitePath('/zh-hans?q=x', SITES), '/?q=x')
  // `/uk` is a language. `/tools` and `/item` only start like one.
  assert.equal(withoutLocale('/item/x'), '/item/x')
  for (const link of ['//evil.example', '/\\evil.example', '/\t/evil.example', `${PUBLIC_SITE}//evil.example`, `${PUBLIC_SITE}.evil.example/x`, 'https://evil.example', 'set/x', '']) assert.equal(sitePath(link, SITES), '', JSON.stringify(link))
  assert.deepEqual([...PREFIXED_LOCALES].sort(), locales.filter(locale => locale !== 'en').sort())
})

test('the links of the assistant keep their query in another language', async () => {
  const paths = ['/', '/set/:slug', '/riven-value', '/endo']
  const { localePath } = await createLocalizedRouting('es', paths)
  assert.equal(localePath('/riven-value?weapon=torid'), '/es/riven-value?weapon=torid')
  assert.equal(localePath('/set/ash_prime_set'), '/es/set/ash_prime_set')
  assert.equal(localePath('/?q=Serration').replace('/es/?', '/es?'), '/es?q=Serration')
})

const render = createMarkdown(SITES)
test('the model cannot bring its own HTML, wherever it writes it', () => {
  assert.ok(!/<script|<img|onerror/.test(render('<script>x</script>\n\n<img src=x onerror=y>\n\n![a](https://evil.example/?d=1)')))
  assert.ok(!/href/.test(render('[x](javascript:alert(1)) [y](data:text/html,1) [z](//evil.example)')))
  // `marked` takes what follows `<kbd>`, `<code>`, `<pre>` and `<script>` as already escaped.
  const PAYLOADS = ['<img/src=x onerror=alert(1)>', '<svg/onload=alert(1)>', '<a/onclick=alert(1)>', '<iframe src=//evil.example>', '<p onmouseover=alert(1)>', '&lt;img src=x&gt;']
  const PLACES = [x => x, x => `Hi ${x}`, x => `- ${x}`, x => `# ${x}`, x => `> ${x}`, x => `| a |\n|---|\n| ${x} |`, x => `[${x}](https://a.uy)`, x => `[a](https://a.uy "${x}")`, x => `**${x}**`, x => `\`${x}\``, x => `\`\`\`${x}\n${x}\n\`\`\``]
  const OURS = /<\/?(?:p|br|strong|em|del|ul|ol|li|h3|h4|blockquote|thead|tbody|tr|th|td|table|pre|code|hr)>|<div class="chat-table" tabindex="0" role="group">|<\/div>|<a href="https:\/\/a\.uy" target="_blank" rel="noopener noreferrer nofollow">|<\/a>|<code class="language-[^"<>]*">/g
  for (const payload of PAYLOADS)
    for (const raw of ['', 'kbd', 'code', 'pre', 'script', 'a', 'b'])
      for (const place of PLACES) {
        const text = place(raw ? `<${raw}>${payload}</${raw}>` : payload)
        const rest = render(text).replace(OURS, '')
        assert.ok(!rest.includes('<'), `a foreign tag came out raw: ${text} -> ${render(text)}`)
      }
  assert.equal(render('a &amp; b & c <br> d'), '<p>a &amp; b &amp; c <br> d</p>\n')
  assert.ok(!render('[a](https://x.example/"onmouseover="y)').includes('"onmouseover'))
})

test('a link of the model to this site opens here, and any other one in its own tab', () => {
  for (const href of ['/\\evil.example', `${PUBLIC_SITE}//evil.example`, '//evil.example', '</\t/evil.example>']) assert.ok(!/data-path|href="\//.test(render(`[x](${href})`)), href)
  assert.match(render(`[c](${page('/fr/set/ash')})`), /href="\/set\/ash" data-path="\/set\/ash"/)
  assert.match(render('[f](https://warframe.fandom.com)'), /target="_blank" rel="noopener noreferrer nofollow"/)
  assert.match(render('|a|b|\n|-|-|\n|1|2|'), /<div class="chat-table" tabindex="0" role="group"><table>/)
})

test('the text for a screen reader has no marks', () => {
  assert.equal(plainText('It has **4,265 sales** in *total*:\n\n| Year | Price |\n|---|---|\n| 2024 | 1p |\n\n- [One](https://x.uy/a)\n<img src=x>'), 'It has 4,265 sales in total:\nYear, Price\n2024, 1p\nOne')
})

test('each tool of the site has its family', () => {
  const FAMILY = {
    search: 'search', get_item: 'items', get_item_history: 'trends', get_item_depth: 'items', get_item_drops: 'missions', list_items: 'items',
    get_highlights: 'trends', list_movers: 'trends', list_sets: 'sets', get_set: 'sets', list_relics: 'relics', get_relic: 'relics',
    list_endo_flips: 'endo', list_ducats: 'endo', list_riven_weapons: 'rivens', get_riven_stats: 'rivens', list_missions: 'missions',
    get_mission: 'missions', get_foundry_item: 'foundry', search_site: 'guides', read_page: 'guides', market_status: 'items',
    list_my_alerts: 'alerts', set_alert: 'alerts', delete_alert: 'alerts', get_my_vault: 'vault', a_tool_of_tomorrow: 'search',
  }
  for (const [tool, family] of Object.entries(FAMILY)) assert.equal(familyOf(tool), family, tool)
  assert.equal(stepDetail({ limit: 5, slug: 'ash_prime_set' }), 'ash prime set')
})

test('the questions to go on come from the first card that has them', () => {
  assert.equal(cardKind('/relic/axi_a1').key, 'relic')
  assert.deepEqual(followUpKeys([{ url: '/guides/x', title: 'x' }]), [])
  assert.deepEqual(followUpKeys([{ url: '/tools/x', title: 'x' }, { url: '/set/ash', title: 'Ash' }]).map(one => one.key), ['assistant.next.set.a', 'assistant.next.set.b'])
})

test('the instructions name the page, the day and who has no account', () => {
  const context = { instructions: 'THE SITE', language: 'Spanish', today: '2026-12-26', page: { path: '/set/ash', title: 'Ash' }, short: false, signedIn: true, note: '' }
  assert.match(systemPrompt(context), /2026-12-26[\s\S]*THE SITE[\s\S]*\/set\/ash/)
  assert.doesNotMatch(systemPrompt(context), /no account open/)
  assert.match(systemPrompt({ ...context, signedIn: false }), /no account open/)
})

test('three answers without an account, and then the sign-in', () => {
  let stored = null
  const trial = createTrial({ read: () => stored, write: value => (stored = value) })
  assert.equal(trial.left(), FREE_QUESTIONS)
  assert.deepEqual([trial.spend(), trial.spend()], [2, 1])
  // Another tab asked the last one.
  stored = `3 ${Date.now()}`
  assert.equal(trial.left(), 0)
  assert.equal(trial.spend(), 0, 'it never goes below zero')
  // Emptying the storage in the middle of a visit does not give them back. A new visit starts from what is stored.
  stored = null
  assert.equal(trial.left(), 0)
  assert.equal(createTrial({ read: () => null, write: () => {} }).left(), FREE_QUESTIONS)
  for (const broken of ['x', '-4', '1.5', '']) assert.equal(createTrial({ read: () => broken && `${broken} ${Date.now()}`, write: () => {} }).left(), FREE_QUESTIONS, broken)
  const kept = (days, count = 3) => createTrial({ read: () => `${count} ${Date.now() - days * 86_400_000}`, write: () => {} }).left()
  assert.equal(kept(179), 0)
  assert.equal(kept(0, 900), 0)
  assert.equal(kept(181), FREE_QUESTIONS, 'forgotten after 180 days, as /privacy says')
  // A browser that does not store still counts the visit.
  const forgetful = createTrial({ read: () => null, write: () => false })
  forgetful.spend()
  assert.equal(forgetful.left(), 2)
})

test('what a question lacks: first the account, then the AI', () => {
  const ask = extra => missingFor({ signedIn: false, accounts: true, left: 1, connected: true, ...extra })
  assert.equal(ask({}), '')
  assert.equal(ask({ connected: false }), 'engine')
  assert.equal(ask({ left: 0 }), 'account')
  assert.equal(ask({ left: 0, connected: false }), 'account')
  assert.equal(ask({ left: 0, signedIn: true }), '')
  assert.equal(ask({ left: 0, accounts: false }), '', 'a site without accounts cannot ask for one')
})

// The keys put together at run time: the compiler of the messages only knows the ones it finds.
test('every text of the chat exists in the 13 languages, with the same gaps', () => {
  const kinds = [...FOLLOWED, 'guide', 'tool', 'page']
  const keys = [
    ...[...FAILURES, 'open', 'noRoom'].map(key => `fail.${key}`),
    ...Object.keys(FAMILY_ICONS).map(key => `step.${key}`),
    ...kinds.map(key => `card.${key}`),
    ...FOLLOWED.flatMap(key => [`next.${key}.a`, `next.${key}.b`]),
    ...['page', ...STARTERS.map(([key]) => key)].map(key => `start.${key}`),
    ...['price', 'ask', 'ev', 'run', 'volume'].map(key => `fact.${key}`),
    ...['type', 'size', 'unreadable', 'many'].map(key => `attach.${key}`),
    ...['browser', 'account', 'nowhere'].map(key => `history.home.${key}`),
    ...['prices', 'relics', 'rivens', 'guides'].map(key => `page.what.${key}`),
    ...['engine', 'data', 'history', 'limits'].map(key => `page.how.${key}`),
  ]
  const leaves = (node, path = '') => Object.entries(node).flatMap(([key, value]) => typeof value === 'string' ? [[path + key, value]] : leaves(value, `${path}${key}.`))
  const english = new Map(leaves(messages.en.assistant))
  for (const key of keys) assert.ok(english.get(key), `assistant.${key} is missing`)
  const gaps = text => [...text.matchAll(/\{(\w+)\}/g)].map(([, name]) => name).sort().join()
  for (const locale of locales) {
    const own = new Map(leaves(messages[locale]?.assistant ?? {}))
    assert.deepEqual([...own.keys()].sort(), [...english.keys()].sort(), locale)
    for (const [key, text] of own) {
      assert.equal(gaps(text), gaps(english.get(key)), `${locale} ${key}`)
      assert.ok(text && !/[@|]/.test(text), `${locale} ${key}: vue-i18n reads @ and | as its own`)
    }
  }
})

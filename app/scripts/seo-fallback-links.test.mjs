import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { compileScript, compileTemplate, parse } from '@vue/compiler-sfc'
import { parse as parseHtml } from '@vue/compiler-dom'
import * as vue from 'vue'
import * as renderer from 'vue/server-renderer'
import ts from 'typescript'

// Compile the actual SFC script and template, so both binding and destination
// classification must work before hydration (including when JS is unavailable).
const filename = 'SeoFallbackTable.vue'
const parsed = parse(await readFile(new URL('../app/components/SeoFallbackTable.vue', import.meta.url), 'utf8'), { filename })
assert.deepEqual(parsed.errors, [])
const script = compileScript(parsed.descriptor, { id: 'seo-fallback-links' })
const template = compileTemplate({ source: parsed.descriptor.template.content, filename, id: 'seo-fallback-links', ssr: true, ssrCssVars: [], compilerOptions: { bindingMetadata: script.bindings } })
assert.deepEqual(template.errors, [])
const execute = source => {
  const context = { exports: {}, require: name => {
    assert.ok(['vue', 'vue/server-renderer'].includes(name))
    return name === 'vue' ? vue : renderer
  } }
  runInNewContext(ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText, context)
  return context.exports
}
const component = execute(script.content).default
component.ssrRender = execute(template.code).ssrRender
const elements = (node, tag) => [...(node.type === 1 && node.tag === tag ? [node] : []), ...(node.children ?? []).flatMap(child => elements(child, tag))]
const attr = (node, name) => node.props.find(prop => prop.name === name)?.value?.content

async function renderLinks(destinations) {
  const app = vue.createSSRApp(component, {
    caption: 'Relic rewards', nameLabel: 'Relic', columns: ['Value'],
    rows: destinations.map((href, index) => ({ key: String(index), href, name: `Relic ${index}`, cells: [index] })),
  })
  const warnings = []
  app.config.warnHandler = warning => warnings.push(warning)
  const html = await renderer.renderToString(app)
  assert.deepEqual(warnings, [])
  return { anchors: elements(parseHtml(html), 'a'), html }
}

test('SSR internal links preserve the supplied locale/query/fragment and stay in the same tab', async () => {
  const hrefs = ['/relic/lith_a1_relic', '/es/relic/lith_a1_relic?refinement=Radiant&mode=all#rewards', '/zh-hant/relic/axi_a1_relic', '#rewards', 'relic/lith_a1_relic']
  const { anchors } = await renderLinks(hrefs)
  assert.equal(anchors.length, hrefs.length)
  anchors.forEach((anchor, index) => {
    assert.equal(attr(anchor, 'href'), hrefs[index])
    assert.equal(attr(anchor, 'target'), undefined)
    assert.equal(attr(anchor, 'rel'), undefined)
  })
})

test('SSR external market links retain a separate tab and noopener', async () => {
  const hrefs = ['https://warframe.market/items/bronco_prime_barrel', 'http://example.test/item', '//example.test/item']
  const { anchors } = await renderLinks(hrefs)
  anchors.forEach((anchor, index) => {
    assert.equal(attr(anchor, 'href'), hrefs[index])
    assert.equal(attr(anchor, 'target'), '_blank')
    assert.equal(attr(anchor, 'rel'), 'noopener')
  })
})

test('SSR link destinations cannot inject attributes', async () => {
  const href = '/es/relic/lith_a1_relic?search=" onclick="bad'
  const { anchors, html } = await renderLinks([href])
  assert.equal(attr(anchors[0], 'href'), href)
  assert.equal(attr(anchors[0], 'onclick'), undefined)
  assert.match(html, /&quot;/)
})

// Exercise the real central layout callback, including client route changes.
test('account robots policy follows all locales without overriding public or mission metadata', async () => {
  const { compile, declarations, locales } = await import('./helpers/locale-routing.mjs')
  const source = await readFile(new URL('../app/utils/seo.ts', import.meta.url), 'utf8')
  const context = { exports: {} }
  runInNewContext(compile(declarations(source, ['LOCALE_PREFIX_RE', 'resolveRobots'])), context)
  const layout = parse(await readFile(new URL('../app/layouts/default.vue', import.meta.url), 'utf8')).descriptor.scriptSetup.content
  const ast = ts.createSourceFile('layout.ts', layout, ts.ScriptTarget.Latest, true)
  const call = ast.statements.find(node => ts.isExpressionStatement(node) && ts.isCallExpression(node.expression) && node.expression.expression.getText(ast) === 'useSeoMeta')
  assert.ok(call, 'central layout registers metadata')
  const route = vue.reactive({ path: '/' })
  const captured = { route, resolveRobots: context.exports.resolveRobots, seo: { value: { title: 'Test', description: 'Test' } }, useSeoMeta: value => { captured.meta = value } }
  runInNewContext(compile(call.getText(ast)), captured)
  for (const locale of locales) {
    const prefix = locale === 'en' ? '' : '/' + locale
    for (const suffix of ['', '/', '?tab=sync', '#profile']) {
      route.path = prefix + '/account' + suffix
      assert.equal(captured.meta.robots(), 'noindex, follow', route.path)
    }
    for (const path of ['/', '/guides/platinum', '/portfolio', '/set', '/relic', '/mission/earth-e-prime', '/accounting', '/tools/account']) {
      route.path = prefix + path
      assert.equal(captured.meta.robots(), undefined, route.path)
    }
  }
  const { createHead, renderSSRHead } = await import('@unhead/vue/server')
  const { useSeoMeta, useHead } = await import('@unhead/vue')
  for (const [path, pageNoindex, expected] of [
    ['/es/account', false, 'noindex, follow'],
    ['/guides/platinum', false, 'index, follow'],
    ['/mission/earth-e-prime', true, 'noindex'],
  ]) {
    route.path = path
    const head = createHead()
    head.push({ meta: [{ name: 'robots', content: 'index, follow' }] })
    const app = vue.createSSRApp({ setup() {
      useSeoMeta(captured.meta)
      if (pageNoindex) useHead({ meta: [{ name: 'robots', content: 'noindex' }] })
      return () => vue.h('main')
    } })
    app.use(head)
    await renderer.renderToString(app)
    const { headTags } = await renderSSRHead(head)
    const tags = elements(parseHtml(headTags), 'meta').filter(node => attr(node, 'name') === 'robots')
    assert.equal(tags.length, 1, path)
    assert.equal(attr(tags[0], 'content'), expected, path)
  }
})

test('sitemap excludes only the account and payment pages of the 13 languages and robots.txt permits their noindex to be read', async () => {
  const { compile, declarations, locales } = await import('./helpers/locale-routing.mjs')
  const source = await readFile(new URL('../nuxt.config.ts', import.meta.url), 'utf8')
  const ast = ts.createSourceFile('config.ts', source, ts.ScriptTarget.Latest, true)
  const config = ast.statements.find(ts.isExportAssignment).expression.arguments[0]
  const property = (node, name) => node.properties.find(p => p.name?.text === name).initializer
  const exclude = property(property(config, 'sitemap'), 'exclude')
  const context = { exports: {} }
  runInNewContext(compile(declarations(source, ['LOCALES', 'NON_DEFAULT_LOCALES']) + '\nexports.exclude = ' + exclude.getText(ast)), context)
  assert.deepEqual(Array.from(context.exports.exclude).sort(), ['/account', '/ad-free'].flatMap(path => locales.map(locale => (locale === 'en' ? '' : '/' + locale) + path)).sort())
  const urls = property(property(config, 'sitemap'), 'urls')
  const routeContext = { exports: {}, TOOL_ROUTES: ['/tools/best', '/tools/example'] }
  runInNewContext(compile('exports.urls = ' + urls.getText(ast)), routeContext)
  assert.deepEqual(JSON.parse(JSON.stringify(routeContext.exports.urls)),
    ['/set', '/relic', '/mission', '/foundry', '/tools/best', '/tools/example'].map(loc => ({ loc, _i18nTransform: true })))
  const robots = await readFile(new URL('../public/robots.txt', import.meta.url), 'utf8')
  const disallowed = [...robots.matchAll(/^Disallow:\s*(.+)$/gm)].map(m => m[1].trim())
  assert.deepEqual(disallowed, ['/live-io/', '/*?source='])
})

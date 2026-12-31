import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { parse } from 'vue/compiler-sfc'

const pages = new URL('../app/pages/', import.meta.url)

test('on a phone the page selector is short, so its arrows stay on the screen', () => {
  let selectors = 0
  for (const name of readdirSync(pages, { recursive: true }).map(String).filter(name => name.endsWith('.vue'))) {
    const source = readFileSync(new URL(encodeURI(name.replaceAll('\\', '/')), pages), 'utf8')
    for (const [tag] of source.matchAll(/<v-pagination\b[^>]*>/g)) {
      selectors++
      // Vuetify shows this many whatever the width, plus the gaps and arrows: five pushed the arrows off a 375 px screen.
      assert.match(tag, /:total-visible="\$vuetify\.display\.xs \? 3 : (?:isMobile|mobile) \? 5 : 9"/, name)
    }
  }
  assert.ok(selectors > 20)
})

test('the cards of a phone list draw their icons as plain marks', () => {
  // VIcon is three components: forty cards with three icons were almost half of the components of a page.
  let lists = 0
  // An icon that opens a tooltip takes its handlers with v-bind, and only a few cards have one.
  const opensTooltip = node => node.props.some(prop => prop.name === 'bind' && !prop.arg)
  const icons = node => (node.tag === 'v-icon' && !opensTooltip(node) ? 1 : 0) + (node.children ?? []).reduce((sum, child) => sum + icons(child), 0)
  for (const name of readdirSync(pages, { recursive: true }).map(String).filter(name => name.endsWith('.vue'))) {
    const walk = node => {
      const loop = node.props?.find(prop => prop.name === 'for')?.exp?.content
      if (loop && node.props.some(prop => prop.name === 'class' && /^an-card( clickable)?$/.test(prop.value?.content ?? ''))) {
        lists++
        assert.equal(icons(node), 0, `${name}: ${loop}`)
      }
      node.children?.forEach(walk)
    }
    walk(parse(readFileSync(new URL(encodeURI(name.replaceAll('\\', '/')), pages), 'utf8')).descriptor.template.ast)
  }
  assert.ok(lists >= 10, `${lists} lists`)
})

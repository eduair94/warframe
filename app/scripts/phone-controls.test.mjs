import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'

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

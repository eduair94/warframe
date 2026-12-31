import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'

const pages = new URL('../app/pages/', import.meta.url)

test('on a phone the page selector shows the pages that fit, so its arrows stay on the screen', () => {
  let selectors = 0
  for (const name of readdirSync(pages, { recursive: true }).map(String).filter(name => name.endsWith('.vue'))) {
    const source = readFileSync(new URL(encodeURI(name.replaceAll('\\', '/')), pages), 'utf8')
    for (const [tag] of source.matchAll(/<v-pagination\b[^>]*>/g)) {
      selectors++
      // With a number, Vuetify shows that many whatever the width: five of them pushed the arrows off a 375 px screen.
      assert.match(tag, /:total-visible="(?:isMobile|mobile) \? undefined : 9"/, name)
    }
  }
  assert.ok(selectors > 20)
})

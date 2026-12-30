import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import test from 'node:test'

// Vuetify only paints the chosen button or chip: a screen reader hears it from `aria-pressed`.
test('every button group and chip group says which option is chosen', async () => {
  const root = new URL('../app/', import.meta.url)
  let options = 0
  for (const file of (await readdir(root, { recursive: true })).filter(name => name.endsWith('.vue'))) {
    const source = await readFile(new URL(file.replaceAll('\\', '/').split('/').map(encodeURIComponent).join('/'), root), 'utf8')
    for (const [button] of source.matchAll(/<button\b(?:[^>"]|"[^"]*")*>/g)) {
      if (/:class="\{[^"]*(?:is-on|is-active|--on)\b/.test(button)) assert.match(button, /aria-(?:pressed|selected|expanded|current)/, `${file}: ${button}`)
    }
    for (const [, group, body] of source.matchAll(/<(v-btn-toggle|v-chip-group)\b.*?>(.*?)<\/\1>/gs)) {
      for (const [option] of body.matchAll(/<v-(?:btn|chip)(?![-\w])(?:[^>"]|"[^"]*")*>/g)) {
        options++
        assert.match(option, /:aria-pressed=/, `${file}: ${option}`)
        if (group === 'v-chip-group') assert.match(option, /role="button"/, `${file}: ${option}`)
      }
    }
  }
  assert.ok(options > 40, `found ${options}`)
})

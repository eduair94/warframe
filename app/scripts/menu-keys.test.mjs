import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { parse } from '@vue/compiler-sfc'
import { compile } from './helpers/locale-routing.mjs'

test('the arrows, Home and End walk the site menu', () => {
  const { scriptSetup, template } = parse(readFileSync(new URL('../app/layouts/default.vue', import.meta.url), 'utf8')).descriptor
  assert.match(template.content, /nav-drawer__list" @keydown="onMenuKey"/)
  const source = scriptSetup.content.match(/function onMenuKey[\s\S]*?\r?\n}/)[0]
  const document = {}
  const entries = ['home', 'sets', 'bug'].map(name => ({ name, focus() { document.activeElement = this } }))
  const scope = { exports: {}, document }
  runInNewContext(compile(source) + '\nexports.press = onMenuKey;', scope)
  let stopped = 0
  const press = key => {
    scope.exports.press({ key, currentTarget: { querySelectorAll: () => entries }, preventDefault: () => stopped++ })
    return document.activeElement.name
  }
  entries[0].focus()
  assert.deepEqual(['ArrowDown', 'End', 'ArrowDown', 'ArrowUp', 'Home'].map(press), ['sets', 'bug', 'home', 'bug', 'home'])
  assert.equal(press('Tab'), 'home')
  assert.equal(stopped, 5, 'other keys keep what they do')
})

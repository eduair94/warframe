import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { afterEach, test } from 'node:test'
import { parse } from '@vue/compiler-sfc'
import { parse as parseHtml } from '@vue/compiler-dom'
import { copyText, isSelectingText } from '../app/utils/copy-text.ts'

const real = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
afterEach(() => {
  Object.defineProperty(globalThis, 'navigator', real)
  delete globalThis.document
  delete globalThis.window
})

/** A page whose clipboard API answers with `write` and whose selection copy answers with `exec`. */
function page({ write, exec, dialog = null }) {
  const log = { api: [], selected: [], parents: [], left: 0, focusBack: 0 }
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: write && { writeText: async (text) => { log.api.push(text); return write() } } } })
  const body = { name: 'body' }
  for (const parent of [body, dialog]) if (parent) parent.appendChild = (field) => { log.parents.push(parent.name); log.left++; field.parent = parent }
  globalThis.document = {
    body,
    activeElement: { closest: () => dialog, focus: () => log.focusBack++ },
    createElement: () => ({ style: {}, focus() {}, select() { log.selected.push(this.value) }, remove() { log.left-- } }),
    execCommand: exec,
  }
  return log
}
const denied = () => { throw new DOMException('Write permission denied.', 'NotAllowedError') }

test('the clipboard API is enough when it works', async () => {
  const log = page({ write: () => {}, exec: () => assert.fail('no second try') })
  assert.equal(await copyText('/w Ordis hi'), true)
  assert.deepEqual(log.api, ['/w Ordis hi'])
})

test('a browser that denies or lacks the clipboard API copies a selection, inside the open dialog', async () => {
  for (const write of [denied, undefined]) {
    const log = page({ write, exec: () => true, dialog: { name: 'dialog' } })
    assert.equal(await copyText('/w Ordis hi'), true)
    assert.deepEqual([log.selected, log.parents, log.left, log.focusBack], [['/w Ordis hi'], ['dialog'], 0, 1])
  }
})

test('a refusal is told to the caller, and nothing is left in the page', async () => {
  for (const exec of [() => false, denied]) {
    const log = page({ write: denied, exec })
    assert.equal(await copyText('x'), false)
    assert.deepEqual([log.parents, log.left, log.focusBack], [['body'], 0, 1])
  }
})

test('the end of a text selection is not a press', () => {
  globalThis.window = { getSelection: () => ({ type: 'Range' }) }
  assert.equal(isSelectingText(), true)
  globalThis.window = { getSelection: () => ({ type: 'Caret' }) }
  assert.equal(isSelectingText(), false)
  globalThis.window = { getSelection: () => null }
  assert.equal(isSelectingText(), false)
})

const nodes = node => [node, ...(node.children ?? []).flatMap(nodes)]
const handler = (node, event) => node.props.find(prop => prop.type === 7 && prop.name === 'on' && prop.arg?.content === event)
for (const [file, rowClass] of [['components/OrderBookDialog.vue', 'obk__row'], ['pages/live.vue', 'ob-order']]) {
  test(`${file}: both sides copy from anywhere on the order, once`, async () => {
    const { template } = parse(await readFile(new URL('../app/' + file, import.meta.url), 'utf8')).descriptor
    const rows = nodes(parseHtml(template.content)).filter(node => node.props?.some(prop => prop.name === 'class' && prop.value?.content.split(' ').includes(rowClass)))
    assert.equal(rows.length, 2)
    for (const row of rows) {
      const press = handler(row, 'click')
      const button = nodes(row).filter(node => node.tag === 'button')
      assert.equal(button.length, 1)
      const copy = handler(button[0], 'click')
      assert.ok(press && copy)
      // Without `stop` a press on the button would copy and count twice.
      assert.deepEqual(copy.modifiers.map(modifier => modifier.content ?? modifier), ['stop'])
      assert.equal(press.exp.content.replace(/^press\w+/, ''), copy.exp.content.replace(/^(?:whisper|copyOrder)/, ''))
    }
  })
}

test('wherever a message is copied, a refusal shows it, selected again each time', async () => {
  for (const [file, places] of [['components/OrderBookDialog.vue', 2], ['components/TradeMessageButtons.vue', 1], ['pages/live.vue', 2], ['pages/endo.vue', 4]]) {
    const { template } = parse(await readFile(new URL('../app/' + file, import.meta.url), 'utf8')).descriptor
    const shown = nodes(parseHtml(template.content)).filter(node => node.tag === 'ManualCopy')
    assert.equal(shown.length, places, file)
    for (const node of shown) assert.ok(node.props.some(prop => prop.arg?.content === 'key' && prop.exp.content === 'refused.attempt'), file)
  }
})

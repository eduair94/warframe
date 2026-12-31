import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { computed, nextTick, reactive, ref, shallowReactive } from 'vue'

registerHooks({
  resolve: (specifier, context, next) => specifier === '~/stores/items'
    ? { url: 'data:text/javascript,export const useItemsStore = () => globalThis.testItems', shortCircuit: true }
    : specifier === '~/stores/translations'
      ? { url: 'data:text/javascript,export const useTranslationsStore = () => globalThis.testNames', shortCircuit: true }
      : next(specifier, context),
})
const names = globalThis.testNames = reactive({ maps: {} })
const { usePageReset } = await import('../app/composables/usePageReset.ts')

test('a filter goes back to the first page; a refresh of the catalogue keeps the reader where they were', async () => {
  const items = (n) => Array.from({ length: n }, (_, i) => i)
  const store = globalThis.testItems = shallowReactive({ allItems: items(100) })
  const min = ref(0), page = ref(1)
  const filtered = computed(() => store.allItems.filter(i => i >= min.value))
  usePageReset(filtered, page, computed(() => Math.max(1, Math.ceil(filtered.value.length / 10))))

  page.value = 5
  store.allItems = items(100)
  await nextTick()
  assert.equal(page.value, 5)
  store.allItems = items(32)
  await nextTick()
  assert.equal(page.value, 4, 'the last page there is')
  min.value = 1
  await nextTick()
  assert.equal(page.value, 1)
})

test('the translated names arrive while the reader searches: they stay on their page', async () => {
  globalThis.testItems = shallowReactive({ allItems: Array.from({ length: 100 }, (_, i) => `relic ${i}`) })
  const search = ref('relic'), page = ref(1)
  const filtered = computed(() => testItems.allItems.filter(name => (names.maps['items:ru']?.[name] ?? name).includes(search.value)))
  usePageReset(filtered, page, computed(() => Math.max(1, Math.ceil(filtered.value.length / 10))))

  page.value = 2
  for (const map of [{ 'relic 0': 'реликвия' }, { 'relic 1': 'реликвия' }]) {
    names.maps['items:ru'] = map
    await nextTick()
    assert.equal(filtered.value.length, 99)
    assert.equal(page.value, 2)
  }
  search.value = 'relic 1'
  await nextTick()
  assert.equal(page.value, 1)
})

test('a list that does not come from the catalogue still goes back after a refresh', async () => {
  const store = globalThis.testItems = shallowReactive({ allItems: [1] })
  const min = ref(0), page = ref(5)
  usePageReset(computed(() => Array.from({ length: 90 }, (_, i) => i).filter(i => i >= min.value)), page, ref(9))
  store.allItems = [2]
  await nextTick()
  await nextTick()
  assert.equal(page.value, 5)
  min.value = 1
  await nextTick()
  assert.equal(page.value, 1)
})

test('the rows come after the page: the number in the address stays, whatever comes first', async () => {
  const rows = n => Array.from({ length: n }, (_, i) => i)
  for (const several of [false, true]) {
    const store = globalThis.testItems = shallowReactive({ allItems: [] })
    const late = ref([]), min = ref(0), kind = ref('a'), page = ref(3)
    const filtered = computed(() => store.allItems.length < 0 ? [] : late.value.filter(i => i >= min.value))
    usePageReset(several ? [filtered, kind] : filtered, page, computed(() => Math.max(1, Math.ceil(filtered.value.length / 10))))
    store.allItems = [1]
    await nextTick()
    assert.equal(page.value, 3, 'the catalogue came first')
    late.value = rows(160)
    await nextTick()
    assert.equal(page.value, 3)
    min.value = 200
    await nextTick()
    assert.equal(page.value, 1, 'a filter without matches')
    if (!several) continue
    min.value = 0
    await nextTick()
    page.value = 2
    kind.value = 'b'
    await nextTick()
    assert.equal(page.value, 1, 'another list')
  }
})

test('no table resets its page each time its rows are computed', async () => {
  const dir = new URL('../app/pages/', import.meta.url)
  for (const file of (await readdir(dir)).filter(name => name.endsWith('.vue'))) {
    assert.doesNotMatch(await readFile(new URL(file, dir), 'utf8'), /watch\(\[?\w*[fF]iltered\b[^)]*\) => \{\s*page\.value = 1/, file)
  }
})

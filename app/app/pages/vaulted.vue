<template>
  <div class="an">
    <div class="an-console">
      <header class="an-hero">
        <div class="an-hero__text">
          <div class="an-eyebrow">{{ t('vaultedPage.eyebrow') }}</div>
          <i18n-t keypath="vaultedPage.hero.title" tag="h1" class="an-title">
            <template #vault><span class="accent-b">{{ t('vaultedPage.hero.titleVault') }}</span></template>
          </i18n-t>
          <p class="an-lede">{{ t('vaultedPage.hero.lede') }}</p>
        </div>
        <client-only>
          <template #fallback><div class="an-hero__hold" aria-hidden="true"></div></template>
          <div v-if="topDeal" class="an-hero__deal">
            <div class="an-hero__deal-label">{{ t('vaultedPage.hero.dealLabel') }}</div>
            <div class="an-hero__deal-plat">{{ fmtPlat(topDeal.market.sell) }}<span>p</span></div>
            <a class="an-hero__deal-name" :href="mkt(topDeal.url_name)" target="_blank" rel="noopener" @click="onMarketOpen(topDeal, 'hero')">{{ localItemName(topDeal) }} →</a>
            <div class="an-hero__deal-sub">{{ t('vaultedPage.hero.dealSub', { vol: fmtPlat(topDeal.market.volume) }) }}</div>
          </div>
          <div v-else-if="!itemsStore.allItems.length" class="an-hero__hold" aria-hidden="true"></div>
        </client-only>
      </header>

      <PrimeResurgenceLinks />

      <MarketTool :ready="!!itemsStore.allItems.length" :failed="itemsStore.failed" :kept="!!fallbackRows.length" :retrying="itemsStore.requested" @retry="itemsStore.requestCatalogue()">
        <template #fallback>
          <p v-if="!fallbackRows.length" class="an-empty">{{ t('vaultedPage.empty') }}</p>
          <SeoFallbackTable
            :caption="t('vaultedPage.hero.title', { vault: t('vaultedPage.hero.titleVault') })"
            :name-label="t('vaultedPage.table.item')"
            :columns="[t('vaultedPage.table.ask'), t('vaultedPage.table.bid'), t('vaultedPage.table.spread'), t('vaultedPage.table.vol')]"
            :rows="fallbackRows"
          />
        </template>

        <div class="an-stats">
          <div class="an-stat"><div class="an-stat__num">{{ stats.total }}</div><div class="an-stat__lbl">{{ t('vaultedPage.stats.total') }}</div></div>
          <div class="an-stat"><div class="an-stat__num is-gold">{{ fmtPlat(stats.priciest) }}p</div><div class="an-stat__lbl">{{ t('vaultedPage.stats.priciest') }}</div></div>
          <div class="an-stat"><div class="an-stat__num is-alt">{{ fmtPlat(stats.avg) }}p</div><div class="an-stat__lbl">{{ t('vaultedPage.stats.avg') }}</div></div>
          <div class="an-stat"><div class="an-stat__num is-good">{{ stats.sets }}</div><div class="an-stat__lbl">{{ t('vaultedPage.stats.sets') }}</div></div>
        </div>

        <section class="an-filters">
          <div class="an-filters__row">
            <v-text-field v-model="search" density="compact" hide-details clearable prepend-inner-icon="mdi-magnify" :label="t('vaultedPage.filters.search')" placeholder="Ash Prime Set" persistent-placeholder class="an-search"></v-text-field>
            <v-text-field v-model.number="minPrice" density="compact" hide-details type="number" min="0" :label="t('vaultedPage.filters.minPrice')" placeholder="20" persistent-placeholder class="an-field"></v-text-field>
            <v-select v-model="sortKey" :items="sortOptions" density="compact" hide-details :label="t('vaultedPage.filters.sortBy')" class="an-field" style="flex: 0 1 220px" @update:model-value="onSortChange"></v-select>
          </div>
          <v-chip-group v-model="category" mandatory column selected-class="an-chip--on" class="an-cats" @update:model-value="onCategoryChange">
            <v-chip v-for="c in categoryOptions" :key="c" :value="c" role="button" :aria-pressed="category === c" size="small">{{ t('vaultedPage.categories.' + c) }}</v-chip>
          </v-chip-group>
          <div class="an-toggles">
            <v-switch v-model="setsOnly" density="compact" hide-details inset color="var(--gain)" :label="t('vaultedPage.filters.setsOnly')" @update:model-value="onToggle('sets_only', $event)"></v-switch>
          </div>
          <div class="an-count">{{ t('vaultedPage.filters.count', { n: filtered.length }, filtered.length) }}</div>
        </section>

        <CatalogueEmpty v-if="!filtered.length">
          {{ t('vaultedPage.empty') }}
        </CatalogueEmpty>

        <div v-else-if="!isMobile" class="an-tablewrap">
          <table class="an-table">
            <thead>
              <tr>
                <th class="col-name">{{ t('vaultedPage.table.item') }}</th>
                <th class="grp-b">{{ t('vaultedPage.table.ask') }}</th>
                <th class="grp-a">{{ t('vaultedPage.table.bid') }}</th>
                <th>{{ t('vaultedPage.table.spread') }}</th>
                <th>{{ t('vaultedPage.table.vol') }}</th>
                <td></td>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, i) in paged" :key="row.url_name" :class="{ 'is-top': row.url_name === topDealUrl }">
                <td class="col-name">
                  <a class="an-name" :href="mkt(row.url_name)" target="_blank" rel="noopener" @click="onMarketOpen(row, 'row', i)">
                    <img class="an-thumb" :src="assetUrl(row.thumb)" alt="" loading="lazy" @error="onImgError" />
                    <span>
                      {{ localItemName(row) }}
                      <span v-if="isFullSet(row)" class="an-badge">{{ t('vaultedPage.row.set') }}</span>
                      <small class="an-sub">{{ t('vaultedPage.categories.' + categoryOf(row.tags)) }}</small>
                    </span>
                  </a>
                </td>
                <td class="grp-b an-num an-strong">{{ priceOrDash(row.market.sell, fmtPlat) }}</td>
                <td class="grp-a an-num">{{ priceOrDash(row.market.buy, fmtPlat) }}</td>
                <td class="an-num">{{ spreadText(row.market, fmtPlat) }}</td>
                <td class="an-num">{{ fmtPlat(row.market.volume) }}</td>
                <td>
                  <v-btn icon size="small" color="#4fb3bf" :href="mkt(row.url_name)" target="_blank" :aria-label="t('vaultedPage.row.open', { name: localItemName(row) })" @click="onMarketOpen(row, 'row', i)">
                    <v-icon>mdi-open-in-new</v-icon>
                  </v-btn>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-else class="an-cards">
          <a v-for="(row, i) in paged" :key="row.url_name" class="an-card" :class="{ 'is-top': row.url_name === topDealUrl }" :href="mkt(row.url_name)" target="_blank" rel="noopener" @click="onMarketOpen(row, 'mobile_card', i)">
            <div class="an-card__head">
              <img class="an-thumb" :src="assetUrl(row.thumb)" alt="" loading="lazy" @error="onImgError" />
              <div class="an-card__title">
                <div class="an-card__name">{{ localItemName(row) }}<span v-if="isFullSet(row)" class="an-badge">{{ t('vaultedPage.row.set') }}</span></div>
                <small class="an-sub">{{ t('vaultedPage.row.catVol', { cat: t('vaultedPage.categories.' + categoryOf(row.tags)), vol: fmtPlat(row.market.volume) }) }}</small>
              </div>
              <i class="mdi mdi-open-in-new v-icon notranslate v-icon--size-default" style="color: var(--teal)" aria-hidden="true" />
            </div>
            <div class="an-card__blocks">
              <div class="an-block an-block--full">
                <div class="an-block__lbl">{{ t('vaultedPage.card.marketValue') }}</div>
                <div class="an-block__row"><span>{{ t('vaultedPage.table.ask') }}</span><b>{{ priceOrDash(row.market.sell, fmtPlat) }}</b></div>
                <div class="an-block__row"><span>{{ t('vaultedPage.table.bid') }}</span><b>{{ priceOrDash(row.market.buy, fmtPlat) }}</b></div>
              </div>
            </div>
          </a>
        </div>

        <div v-if="filtered.length > perPage" class="an-pager">
          <v-pagination v-model="page" :length="pageCount" :total-visible="$vuetify.display.xs ? 3 : isMobile ? 5 : 9" color="var(--gold)" @update:model-value="onPageChange"></v-pagination>
        </div>
      </MarketTool>
    </div>

    <client-only>

      <v-alert class="an-disclaimer bg-blue-darken-4" type="info" density="compact">
        {{ t('vaultedPage.disclaimer') }}
      </v-alert>
    </client-only>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useDisplay } from 'vuetify'
import { useItemsStore } from '~/stores/items'
import { isVaultedPrime } from '~/utils/vaulted-prime'

const { t } = useI18n()
const localePath = useLocalePath()
const { localItemName } = useLocalizedName()
const itemsStore = useItemsStore()
const allItems = computed(() => itemsStore.allItems)

const { mobile } = useDisplay()
const isMobile = computed(() => mobile.value)

// filter/sort/pager state (was data())
const search = ref('')
const minPrice = ref<number>(0)
const category = ref('All')
const sortKey = ref('price')
const setsOnly = ref(false)
// The catalogue's `set` flag also marks the parts of a set; only the assembled set has this suffix.
function isFullSet(row: any): boolean {
  return row.url_name.endsWith('_set')
}
const page = ref(1)
const perPage = 25
const placeholderImg =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='44' height='44'%3E%3Crect width='44' height='44' rx='8' fill='%232a2a3d'/%3E%3Cpath d='M22 11 L31 22 L22 33 L13 22 Z' fill='none' stroke='%234fb3bf' stroke-width='2' opacity='0.75'/%3E%3C/svg%3E"
const sortOptions = computed(() => [
  { title: t('vaultedPage.sort.price'), value: 'price' },
  { title: t('vaultedPage.sort.volume'), value: 'volume' },
  { title: t('vaultedPage.sort.name'), value: 'name' },
])

const vaultedItems = computed<any[]>(() =>
  (allItems.value as any[]).filter((i) => isVaultedPrime(i) && i.market && i.market.sell > 0)
)

const categoryOptions = computed<string[]>(() => {
  const present = new Set<string>()
  for (const r of vaultedItems.value) present.add(categoryOf(r.tags))
  const order = ['Warframe', 'Primary', 'Secondary', 'Melee', 'Sentinel', 'Companion', 'Other']
  return ['All', ...order.filter((c) => present.has(c))]
})

const filtered = computed<any[]>(() => {
  const q = (search.value || '').toString().trim().toLowerCase()
  const minP = Number(minPrice.value) || 0
  const list = vaultedItems.value.filter((r) => {
    if (q && !(r.item_name.toLowerCase().includes(q) || localItemName(r).toLowerCase().includes(q))) return false
    if (category.value !== 'All' && categoryOf(r.tags) !== category.value) return false
    if ((r.market.sell || 0) < minP) return false
    if (setsOnly.value && !isFullSet(r)) return false
    return true
  })
  const dir = (a: number, b: number) => b - a
  const sorters: Record<string, (a: any, b: any) => number> = {
    price: (a, b) => dir(a.market.sell, b.market.sell),
    volume: (a, b) => dir(a.market.volume || 0, b.market.volume || 0),
    name: (a, b) => a.item_name.localeCompare(b.item_name),
  }
  return list.slice().sort(sorters[sortKey.value] || sorters.price)
})

// SSR-only crawlable snapshot for <SeoFallbackTable> (see that component for
// why): top 150 vaulted items by price — the same default sort the live table
// opens on. `filtered` comes from the items store (`itemsStore.allItems`),
// which is populated during SSR.
const fallbackRows = useOpeningView('vaulted', () => !!itemsStore.allItems.length, () =>
  filtered.value.slice(0, 150).map((row) => ({
    key: row.url_name,
    href: isFullSet(row) ? localePath('/set/' + row.url_name) : mkt(row.url_name),
    name: row.item_name,
    cells: [
      priceOrDash(row.market.sell, fmtPlat),
      priceOrDash(row.market.buy, fmtPlat),
      spreadText(row.market, fmtPlat),
      fmtPlat(row.market.volume),
    ],
  })),
)

const pageCount = computed(() => Math.max(1, Math.ceil(filtered.value.length / perPage)))

const paged = computed<any[]>(() => {
  const start = (page.value - 1) * perPage
  return filtered.value.slice(start, start + perPage)
})

const topDeal = computed<any>(() => {
  let best: any = null
  for (const r of vaultedItems.value) if (!best || r.market.sell > best.market.sell) best = r
  return best
})

const topDealUrl = computed<string>(() => {
  let best: any = null
  for (const r of filtered.value) if (!best || r.market.sell > best.market.sell) best = r
  return best ? best.url_name : ''
})

const stats = computed<any>(() => {
  const list = vaultedItems.value
  const prices = list.map((r) => r.market.sell)
  return {
    total: list.length,
    priciest: prices.length ? Math.max(...prices) : 0,
    avg: prices.length ? prices.reduce((s, v) => s + v, 0) / prices.length : 0,
    sets: list.filter(isFullSet).length,
  }
})

usePageReset(filtered, page, pageCount)

// ── Analytics ───────────────────────────────────────────────────────────────
// Same schema as the other ledger pages (ducats / screener / vaulted-worth) so
// the four are comparable in GA4. Nothing is emitted from a computed: the list
// recomputes on every price poll, so every hook below hangs off an explicit
// user interaction or a debounced watch of a raw input ref.
const { trackSearch, trackFilter, trackSort, trackAction, trackMarketOpen } = useAnalytics()

const TRACK_DEBOUNCE = 700
let searchTimer: ReturnType<typeof setTimeout> | null = null
let priceTimer: ReturnType<typeof setTimeout> | null = null
let pageTimer: ReturnType<typeof setTimeout> | null = null

// One event per typed query, never one per keystroke.
watch(search, (term) => {
  if (searchTimer) clearTimeout(searchTimer)
  const q = (term || '').toString().trim()
  if (!q) return
  searchTimer = setTimeout(() => trackSearch(q, filtered.value.length), TRACK_DEBOUNCE)
})

watch(minPrice, (v) => {
  if (priceTimer) clearTimeout(priceTimer)
  priceTimer = setTimeout(() => trackFilter('min_price', Number(v) || 0), TRACK_DEBOUNCE)
})

function onCategoryChange(v: any) {
  trackFilter('category', String(v))
}
function onSortChange(v: any) {
  trackSort(String(v))
}
function onToggle(name: string, v: any) {
  trackFilter(name, !!v)
}
// Clicking through a long ledger fires one event per page; only the page the
// user settles on is worth reporting.
function onPageChange(p: any) {
  if (pageTimer) clearTimeout(pageTimer)
  pageTimer = setTimeout(() => trackAction('page_change', { page: Number(p) || 1 }), 500)
}
// `position` is the row's absolute rank in the current result set, so GA4 can
// tell a top-of-list click from a page-4 click. item_name (English) is the
// canonical key — the localized label would explode cardinality.
function onMarketOpen(row: any, source: string, index?: number) {
  trackMarketOpen(row.item_name, {
    source,
    position: index === undefined ? undefined : (page.value - 1) * perPage + index + 1,
  })
}

onBeforeUnmount(() => {
  // A pending timer would otherwise fire after the route changed and be
  // attributed to the next page's `tool`.
  if (searchTimer) clearTimeout(searchTimer)
  if (priceTimer) clearTimeout(priceTimer)
  if (pageTimer) clearTimeout(pageTimer)
})

function assetUrl(thumb: string): string {
  return 'https://warframe.market/static/assets/' + (thumb || '')
}
function mkt(urlName: string): string {
  return 'https://warframe.market/items/' + urlName
}
function onImgError(e: any) {
  const img = e.target
  if (!img || img.dataset.fallback) return
  img.dataset.fallback = '1'
  img.src = placeholderImg
}
function categoryOf(tags: string[] = []): string {
  const t = (tags || []).map((x) => (x || '').toLowerCase())
  if (t.includes('warframe')) return 'Warframe'
  if (t.includes('primary')) return 'Primary'
  if (t.includes('secondary')) return 'Secondary'
  if (t.includes('melee')) return 'Melee'
  if (t.includes('sentinel')) return 'Sentinel'
  if (t.includes('companion') || t.includes('pet')) return 'Companion'
  return 'Other'
}
function fmtPlat(n: number): string {
  return Math.round(Number(n) || 0).toLocaleString('en-US')
}

// Hide the global loading spinner once mounted (project rule). Bounded retry:
// the #spinner-wrapper element is injected by the (not-yet-wired) LoadingBar
// component; if it never appears we stop after a few ticks instead of looping
// forever (the old Options-API version recursed unbounded).
function finishLoading(attempt = 0) {
  nextTick(() => {
    const el = document.getElementById('spinner-wrapper')
    if (el) el.style.display = 'none'
    else if (attempt < 20) finishLoading(attempt + 1)
  })
}

onMounted(() => {
  finishLoading()
})
</script>

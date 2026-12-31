<template>
  <div class="an">
    <div class="an-console">
      <header class="an-hero">
        <div class="an-hero__text">
          <div class="an-eyebrow">{{ t('volatility.eyebrow') }}</div>
          <i18n-t keypath="volatility.hero.title" tag="h1" class="an-title">
            <template #stable><span class="accent-a">{{ t('volatility.hero.titleStable') }}</span></template>
            <template #wild><span class="accent-b">{{ t('volatility.hero.titleWild') }}</span></template>
          </i18n-t>
          <p class="an-lede">{{ t('volatility.hero.lede') }}</p>
        </div>
        <client-only>
          <template #fallback><div class="an-hero__hold" aria-hidden="true"></div></template>
          <div v-if="topDeal" class="an-hero__deal">
            <div class="an-hero__deal-label">{{ t('volatility.hero.dealLabel') }}</div>
            <div class="an-hero__deal-plat">{{ topDeal.volatility.toFixed(1) }}<span>{{ t('volatility.hero.cv') }}</span></div>
            <a class="an-hero__deal-name" :href="mkt(topDeal.url_name)" target="_blank" rel="noopener" @click="onMarketOpen(topDeal, 'hero')">
              {{ localItemName(topDeal) }} →
            </a>
            <div class="an-hero__deal-sub">{{ t('volatility.hero.dealSub', { price: fmtPlat(priceOf(topDeal)), vol: fmtPlat(topDeal.volume) }) }}</div>
          </div>
          <div v-else-if="!ready" class="an-hero__hold" aria-hidden="true"></div>
        </client-only>
      </header>

      <MarketTool :ready="ready" :failed="loadError" :kept="!!fallbackRows.length" @retry="retry">
        <template #fallback>
          <SeoFallbackTable
            :caption="t('volatility.hero.title', { stable: t('volatility.hero.titleStable'), wild: t('volatility.hero.titleWild') })"
            :name-label="t('volatility.table.item')"
            :columns="[t('volatility.table.price'), t('volatility.table.volatility'), t('volatility.table.trend'), t('volatility.table.vol')]"
            :rows="fallbackRows"
          />
        </template>

        <div class="an-stats">
          <div class="an-stat">
            <div class="an-stat__num">{{ stats.scored }}</div>
            <div class="an-stat__lbl">{{ t('volatility.stats.scored') }}</div>
          </div>
          <div class="an-stat">
            <div class="an-stat__num is-bad">{{ fmtVol(stats.mostVolatile) }}</div>
            <div class="an-stat__lbl">{{ t('volatility.stats.mostVolatile') }}</div>
          </div>
          <div class="an-stat">
            <div class="an-stat__num is-good">{{ fmtVol(stats.mostStable) }}</div>
            <div class="an-stat__lbl">{{ t('volatility.stats.mostStable') }}</div>
          </div>
          <div class="an-stat">
            <div class="an-stat__num is-alt">{{ meta.maxHistoryDays }}</div>
            <div class="an-stat__lbl">{{ t('volatility.stats.history') }}</div>
          </div>
        </div>

        <section class="an-filters">
          <div class="an-filters__row">
            <v-text-field v-model="search" density="compact" hide-details clearable prepend-inner-icon="mdi-magnify" :label="t('volatility.filters.search')" placeholder="Ash Prime Set" persistent-placeholder class="an-search"></v-text-field>
            <div class="an-refine">
              <div class="an-refine__lbl">{{ t('volatility.filters.board') }}</div>
              <v-btn-toggle v-model="mode" mandatory density="compact">
                <v-btn value="volatile" :aria-pressed="mode === 'volatile'" size="small">{{ t('volatility.filters.boardVolatile') }}</v-btn>
                <v-btn value="stable" :aria-pressed="mode === 'stable'" size="small">{{ t('volatility.filters.boardStable') }}</v-btn>
              </v-btn-toggle>
            </div>
          </div>
          <v-chip-group v-model="category" mandatory column class="an-cats" selected-class="an-chip--on">
            <v-chip v-for="c in categoryOptions" :key="c" :value="c" role="button" :aria-pressed="category === c" size="small">{{ t('volatility.categories.' + c) }}</v-chip>
          </v-chip-group>
          <div class="an-count">{{ t('volatility.filters.count', { n: filtered.length }, filtered.length) }}</div>
        </section>

        <v-alert v-if="loadError" type="error" density="compact" class="ma-4">
          {{ t('volatility.loadError') }}
        </v-alert>
        <div v-else-if="!filtered.length" class="an-empty">
          {{ emptyMessage }}
        </div>

        <div v-else-if="!mobile" class="an-tablewrap">
          <table class="an-table">
            <thead>
              <tr>
                <th class="col-name">{{ t('volatility.table.item') }}</th>
                <th>{{ t('volatility.table.price') }}</th>
                <th>{{ t('volatility.table.volatility') }}</th>
                <th>{{ t('volatility.table.trend') }}</th>
                <th>{{ t('volatility.table.vol') }}</th>
                <th>{{ t('volatility.table.history') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, i) in paged" :key="row.url_name" :class="{ 'is-top': row.url_name === topDealUrl }">
                <td class="col-name">
                  <a class="an-name" :href="mkt(row.url_name)" target="_blank" rel="noopener" @click="onMarketOpen(row, 'row', rank(i))">
                    <img class="an-thumb" :src="assetUrl(row.thumb)" alt="" loading="lazy" @error="onImgError" />
                    <span>
                      {{ localItemName(row) }}
                      <span v-if="row.vaulted" class="an-badge">{{ t('volatility.row.vaulted') }}</span>
                      <small class="an-sub">{{ t('volatility.row.tracked', { days: row.dataDays }) }}</small>
                    </span>
                  </a>
                </td>
                <td class="an-num an-strong">{{ fmtPlat(priceOf(row)) }}p</td>
                <td>
                  <span class="pill" :class="volClass(row.volatility)">
                    {{ row.volatility.toFixed(1) }}%
                    <b>{{ volLabel(row.volatility) }}</b>
                  </span>
                </td>
                <td class="an-num"><span :class="trendClass(row.trend)">{{ trendArrow(row.trend) }}</span></td>
                <td class="an-num">{{ fmtPlat(row.volume) }}</td>
                <td><span class="an-spark" v-html="sparkSvg(row.spark, row.change7d)"></span></td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-else class="an-cards">
          <a v-for="(row, i) in paged" :key="row.url_name" class="an-card" :class="{ 'is-top': row.url_name === topDealUrl }" :href="mkt(row.url_name)" target="_blank" rel="noopener" @click="onMarketOpen(row, 'mobile_card', rank(i))">
            <div class="an-card__head">
              <img class="an-thumb" :src="assetUrl(row.thumb)" alt="" loading="lazy" @error="onImgError" />
              <div class="an-card__title">
                <div class="an-card__name">{{ localItemName(row) }}<span v-if="row.vaulted" class="an-badge">{{ t('volatility.row.vaulted') }}</span></div>
                <small class="an-sub">{{ t('volatility.card.priceTracked', { price: fmtPlat(priceOf(row)), days: row.dataDays }) }}</small>
              </div>
              <span class="pill" :class="volClass(row.volatility)">
                {{ row.volatility.toFixed(1) }}%
                <b>{{ volLabel(row.volatility) }}</b>
              </span>
            </div>
            <div class="an-card__blocks">
              <div class="an-block an-block--full">
                <div class="an-block__lbl">{{ t('volatility.card.priceHistory', { days: row.dataDays }) }}</div>
                <span class="an-spark an-spark--wide" v-html="sparkSvg(row.spark, row.change7d)"></span>
              </div>
            </div>
          </a>
        </div>

        <div v-if="filtered.length > perPage" class="an-pager">
          <v-pagination v-model="page" :length="pageCount" :total-visible="$vuetify.display.xs ? 3 : mobile ? 5 : 9" color="var(--gold)" @update:model-value="onPageChange"></v-pagination>
        </div>
      </MarketTool>
    </div>

    <client-only>

      <v-alert class="an-disclaimer bg-blue-darken-4" type="info" density="compact">
        {{ t('volatility.disclaimer') }}
      </v-alert>
    </client-only>
  </div>
</template>

<script setup lang="ts">
import { isTraded, tradedFirst } from '~/utils/traded'
import { sparkSvg } from '~/utils/spark'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useDisplay } from 'vuetify'

const { t } = useI18n()
const localePath = useLocalePath()
const { localItemName } = useLocalizedName()

const { items, meta, loadError, ready, retry } = await useLateMarketAnalytics('volatility')

const { mobile } = useDisplay()

// old data() locals
const search = ref('')
const mode = ref('volatile')
const category = ref('All')
const page = ref(1)
const perPage = 25
const placeholderImg =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='44' height='44'%3E%3Crect width='44' height='44' rx='8' fill='%232a2a3d'/%3E%3Cpath d='M22 11 L31 22 L22 33 L13 22 Z' fill='none' stroke='%234fb3bf' stroke-width='2' opacity='0.75'/%3E%3C/svg%3E"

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
function priceOf(row: any): number {
  return Number(row.avg_price) > 0 ? row.avg_price : row.sell
}
function categoryOf(tags: string[] = []): string {
  const t = (tags || []).map((x) => (x || '').toLowerCase())
  if (t.includes('warframe')) return 'Warframe'
  if (t.includes('primary')) return 'Primary'
  if (t.includes('secondary')) return 'Secondary'
  if (t.includes('melee')) return 'Melee'
  if (t.includes('mod')) return 'Mod'
  if (t.includes('sentinel')) return 'Sentinel'
  if (t.includes('companion') || t.includes('pet')) return 'Companion'
  if (t.includes('arcane_enhancement') || t.includes('arcane')) return 'Arcane'
  return 'Other'
}
function volClass(v: number): string {
  if (v > 25) return 'pill--bad'
  if (v >= 10) return 'pill--alt'
  return 'pill--good'
}
function volLabel(v: number): string {
  if (v > 25) return t('volatility.level.high')
  if (v >= 10) return t('volatility.level.medium')
  return t('volatility.level.low')
}
function trendArrow(t: string): string {
  return t === 'up' ? '▲' : t === 'down' ? '▼' : '▬'
}
function trendClass(t: string): string {
  return t === 'up' ? 'up' : t === 'down' ? 'down' : 'flat'
}
function fmtPlat(n: number): string {
  return Math.round(Number(n) || 0).toLocaleString('en-US')
}
function fmtVol(n: number): string {
  return `${(Number(n) || 0).toFixed(1)}%`
}

const categoryOptions = computed<string[]>(() => {
  const present = new Set<string>()
  for (const r of items.value) present.add(categoryOf(r.tags))
  const order = ['Warframe', 'Primary', 'Secondary', 'Melee', 'Mod', 'Sentinel', 'Companion', 'Arcane', 'Other']
  return ['All', ...order.filter((c) => present.has(c))]
})

const filtered = computed<any[]>(() => {
  const q = (search.value || '').toString().trim().toLowerCase()
  let list = items.value.filter((r) => {
    if (r.volatility === null || r.volatility === undefined) return false
    if (q && !(r.item_name.toLowerCase().includes(q) || localItemName(r).toLowerCase().includes(q))) return false
    if (category.value !== 'All' && categoryOf(r.tags) !== category.value) return false
    if (mode.value === 'stable' && (r.dataDays || 0) < 7) return false
    return true
  })
  if (mode.value === 'stable') list = list.slice().sort(tradedFirst((a, b) => a.volatility - b.volatility))
  else list = list.slice().sort(tradedFirst((a, b) => b.volatility - a.volatility))
  return list
})

// SSR-only crawlable snapshot for <SeoFallbackTable> (see that component for
// why): top 150 of the same most-volatile-first list the live table opens on.
// `items` (and so `filtered`) comes from useAsyncData, populated during SSR.
const fallbackRows = useOpeningView('volatility', () => ready.value, () =>
  filtered.value.slice(0, 150).map((row) => ({
    key: row.url_name,
    href: row.url_name.endsWith('_set') ? localePath('/set/' + row.url_name) : mkt(row.url_name),
    name: row.item_name,
    cells: [`${fmtPlat(priceOf(row))}p`, fmtVol(row.volatility), trendArrow(row.trend), fmtPlat(row.volume)],
  })),
)

const pageCount = computed(() => Math.max(1, Math.ceil(filtered.value.length / perPage)))
const paged = computed<any[]>(() => {
  const start = (page.value - 1) * perPage
  return filtered.value.slice(start, start + perPage)
})
const topDeal = computed<any>(() => {
  let best: any = null
  for (const r of items.value) {
    if (r.volatility === null || r.volatility === undefined || !isTraded(r)) continue
    if (!best || r.volatility > best.volatility) best = r
  }
  return best
})
const topDealUrl = computed(() => (filtered.value.length ? filtered.value[0].url_name : ''))
const emptyMessage = computed(() => {
  const anyScored = items.value.some((r) => r.volatility !== null && r.volatility !== undefined)
  if (!anyScored) return t('volatility.empty.noHistory')
  return t('volatility.empty.noMatch')
})
const stats = computed<any>(() => {
  const scored = items.value.filter((r) => r.volatility !== null && r.volatility !== undefined)
  const traded = scored.filter(isTraded)
  const stableVols = traded.filter((r) => (r.dataDays || 0) >= 7).map((r) => r.volatility)
  const vols = traded.map((r) => r.volatility)
  return {
    scored: scored.length,
    mostVolatile: vols.length ? Math.max(...vols) : 0,
    mostStable: stableVols.length ? Math.min(...stableVols) : 0,
  }
})

usePageReset(filtered, page, pageCount)

// --- Analytics -------------------------------------------------------------
// This board is read-only, so the only questions worth answering are how people
// narrow it down and which item they ultimately leave for on warframe.market.
const { trackSearch, trackFilter, trackAction, trackMarketOpen } = useAnalytics()

// The search box is a raw text field: debounce so one typed query is one event
// instead of one per keystroke, and report the count the user landed on.
let searchTimer: ReturnType<typeof setTimeout> | null = null
watch(search, (q) => {
  if (searchTimer) clearTimeout(searchTimer)
  const term = (q || '').toString().trim()
  if (!term) return
  searchTimer = setTimeout(() => trackSearch(term, filtered.value.length), 700)
})
onBeforeUnmount(() => {
  if (searchTimer) clearTimeout(searchTimer)
})

// These refs are only ever written by their own control, so a watcher is
// equivalent to a click handler and keeps the template untouched.
watch(mode, (v) => trackFilter('mode', v))
watch(category, (v) => trackFilter('category', v || 'All'))

/** 1-based position across the whole filtered list, not just the current page. */
function rank(index: number): number {
  return (page.value - 1) * perPage + index + 1
}
// Fired from the pager itself rather than a `page` watcher: the filter reset
// above also writes `page`, and that is not a user paging through results.
function onPageChange(p: number) {
  trackAction('page_change', { page: p, results_count: filtered.value.length })
}
// English item_name (the canonical key) keeps this dimension low-cardinality
// across locales.
function onMarketOpen(row: any, source: string, position?: number) {
  trackMarketOpen(row.item_name, { source, position })
}

// Hide the global loading spinner once mounted (project rule). Bounded retry:
// the #spinner-wrapper element is injected by the (not-yet-wired) LoadingBar
// component; if it never appears we stop after a few ticks instead of looping
// forever (the old Options-API version recursed unbounded).
function finishLoading(attempt = 0) {
  nextTick(() => {
    const el = document.getElementById('spinner-wrapper')
    if (el) (el as HTMLElement).style.display = 'none'
    else if (attempt < 20) finishLoading(attempt + 1)
  })
}

onMounted(() => {
  finishLoading()
})
</script>

<style scoped>
.an-stat__num.is-bad {
  color: var(--loss);
}
.pill--bad {
  background: rgba(229, 115, 115, 0.14);
  color: #f3a3a3;
  border-color: rgba(229, 115, 115, 0.45);
}
.an-spark {
  display: inline-flex;
  align-items: center;
  vertical-align: middle;
}
.an-spark--wide :deep(svg) {
  width: 100%;
  height: 34px;
}
</style>

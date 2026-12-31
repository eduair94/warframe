<template>
  <div class="an">
    <div class="an-console">
      <header class="an-hero">
        <div class="an-hero__text">
          <div class="an-eyebrow">{{ t('comparison.eyebrow') }}</div>
          <i18n-t keypath="comparison.hero.title" tag="h1" class="an-title">
            <template #set><span class="accent-a">{{ t('comparison.hero.titleSet') }}</span></template>
            <template #parts><span class="accent-b">{{ t('comparison.hero.titleParts') }}</span></template>
          </i18n-t>
          <p class="an-lede">{{ t('comparison.hero.lede') }}</p>
        </div>
        <client-only>
          <div v-if="topDeal" class="an-hero__deal">
            <div class="an-hero__deal-label">{{ t('comparison.hero.dealLabel') }}</div>
            <div class="an-hero__deal-plat">{{ fmtPlat(topDeal.acquire.save) }}<span>p</span></div>
            <NuxtLink class="an-hero__deal-name" :to="localePath('/set/' + topDeal.url_name)" @click="onSetNav(topDeal, 'hero')">
              {{ localItemName(topDeal).replace(' Set', '') }} →
            </NuxtLink>
            <div class="an-hero__deal-sub">
              {{ t('comparison.hero.dealSub', { pct: fmtPct(topDeal.acquire.savePct) }) }}
            </div>
          </div>
        </client-only>
      </header>

      <p class="an-note">{{ t('comparison.pricingNote') }}</p>

      <client-only>
        <template #fallback>
          <SeoFallbackTable
            :caption="t('comparison.eyebrow')"
            :name-label="t('comparison.table.set')"
            :columns="[
              t('comparison.table.costToAcquire') + ' – ' + t('comparison.table.set'),
              t('comparison.table.costToAcquire') + ' – ' + t('comparison.table.parts'),
              t('comparison.table.resaleValue') + ' – ' + t('comparison.table.parts'),
              t('comparison.table.vol'),
            ]"
            :rows="fallbackRows"
          />
        </template>

        <div class="an-stats">
          <div class="an-stat">
            <div class="an-stat__num">{{ stats.total }}</div>
            <div class="an-stat__lbl">{{ t('comparison.stats.setsCompared') }}</div>
          </div>
          <div class="an-stat">
            <div class="an-stat__num is-good">{{ stats.partsCheaper }}</div>
            <div class="an-stat__lbl">{{ t('comparison.stats.cheaperByParts') }}</div>
          </div>
          <div class="an-stat">
            <div class="an-stat__num is-alt">{{ stats.setCheaper }}</div>
            <div class="an-stat__lbl">{{ t('comparison.stats.cheaperAsSet') }}</div>
          </div>
          <div class="an-stat">
            <div class="an-stat__num is-good">{{ fmtPct(stats.avgSavePct) }}</div>
            <div class="an-stat__lbl">{{ t('comparison.stats.avgPartsSaving') }}</div>
          </div>
        </div>

        <section class="an-filters">
          <div class="an-filters__row">
            <v-text-field
              v-model="search"
              density="compact"
              hide-details
              clearable
              prepend-inner-icon="mdi-magnify"
              :label="t('comparison.filters.search')"
              placeholder="Ash Prime"
              persistent-placeholder
              class="an-search"
            ></v-text-field>
            <v-text-field
              v-model.number="minVolume"
              density="compact"
              hide-details
              type="number"
              min="0"
              :label="t('comparison.filters.minVolume')"
              placeholder="10"
              persistent-placeholder
              class="an-field"
            ></v-text-field>
            <v-select
              v-model="sortKey"
              :items="sortOptions"
              density="compact"
              hide-details
              :label="t('comparison.filters.sortBy')"
              class="an-field"
              style="flex: 0 1 220px"
              @update:model-value="onSortChange"
            ></v-select>
          </div>

          <v-chip-group v-model="category" mandatory column selected-class="an-chip--on" class="an-cats" @update:model-value="onCategoryChange">
            <v-chip
              v-for="cat in categoryOptions"
              :key="cat"
              :value="cat" role="button" :aria-pressed="category === cat"
              size="small"
            >
              {{ t('comparison.categories.' + cat) }}
            </v-chip>
          </v-chip-group>

          <div class="an-toggles">
            <v-switch
              v-model="onlyPartsCheaper"
              density="compact"
              hide-details
              inset
              color="var(--energy)"
              :label="t('comparison.filters.onlyPartsCheaper')"
              @update:model-value="onFilterToggle('only_parts_cheaper', $event)"
            ></v-switch>
            <v-switch
              v-model="onlyResellHigher"
              density="compact"
              hide-details
              inset
              color="var(--orokin)"
              :label="t('comparison.filters.onlyResellHigher')"
              @update:model-value="onFilterToggle('only_resell_higher', $event)"
            ></v-switch>
          </div>
          <div class="an-count">
            {{ t('comparison.filters.count', { n: filtered.length }, filtered.length) }}
          </div>
        </section>

        <v-alert v-if="loadError" type="error" density="compact" class="ma-4">
          {{ t('comparison.loadError') }}
        </v-alert>
        <div v-else-if="!filtered.length" class="an-empty">
          {{ t('comparison.empty') }}
        </div>

        <div v-else-if="!mobile" class="an-tablewrap">
          <table class="an-table">
            <thead>
              <tr>
                <th class="col-name">{{ t('comparison.table.set') }}</th>
                <th class="col-grp grp-a" colspan="3">{{ t('comparison.table.costToAcquire') }}</th>
                <th class="col-grp grp-b" colspan="3">{{ t('comparison.table.resaleValue') }}</th>
                <th>{{ t('comparison.table.vol') }}</th>
                <td></td>
              </tr>
              <tr class="an-table__subhead">
                <td></td>
                <th class="grp-a">{{ t('comparison.table.set') }}</th>
                <th class="grp-a">{{ t('comparison.table.parts') }}</th>
                <th class="grp-a">{{ t('comparison.table.verdict') }}</th>
                <th class="grp-b">{{ t('comparison.table.set') }}</th>
                <th class="grp-b">{{ t('comparison.table.parts') }}</th>
                <th class="grp-b">Δ</th>
                <td></td>
                <td></td>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in paged"
                :key="row.url_name"
                :class="{ 'is-top': row.url_name === topDealUrl }"
              >
                <td class="col-name">
                  <NuxtLink class="an-name" :to="localePath('/set/' + row.url_name)" @click="onSetNav(row, 'row')">
                    <img class="an-thumb" :src="assetUrl(row.thumb)" alt="" loading="lazy" @error="onImgError" />
                    <span>
                      {{ localItemName(row).replace(' Set', '') }}
                      <span v-if="row.url_name === topDealUrl" class="an-badge">{{ t('comparison.row.best') }}</span>
                      <small class="an-sub">
                        {{ t('comparison.row.parts', { n: row.partsCount }) }}
                        <span v-if="row.missingParts" class="an-warn">{{ t('comparison.row.unpriced', { n: row.missingParts }) }}</span>
                      </small>
                    </span>
                  </NuxtLink>
                </td>
                <td class="grp-a an-num">{{ fmtQuote(row.acquire.setCost) }}</td>
                <td class="grp-a an-num an-strong">{{ fmtQuote(row.acquire.partsCost) }}</td>
                <td class="grp-a">
                  <span class="pill" :class="verdict(row).cls">
                    {{ verdict(row).label }}
                    <b v-if="verdict(row).amount">{{ verdict(row).amount }}</b>
                  </span>
                </td>
                <td class="grp-b an-num">{{ fmtQuote(row.resale.setValue) }}</td>
                <td class="grp-b an-num">{{ fmtQuote(row.resale.partsValue) }}</td>
                <td class="grp-b an-num" :class="deltaCls(row.resale.extra)">{{ fmtDifference(row.resale.extra) }}</td>
                <td class="an-num">{{ fmtPlat(row.set.volume) }}</td>
                <td>
                  <v-btn icon size="small" color="#35d6d0" :to="localePath('/set/' + row.url_name)" :aria-label="t('comparison.row.viewAria', { name: localItemName(row) })" @click="onSetNav(row, 'row')">
                    <v-icon>mdi-arrow-right-circle</v-icon>
                  </v-btn>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-else class="an-cards">
          <NuxtLink
            v-for="row in paged"
            :key="row.url_name"
            class="an-card"
            :class="{ 'is-top': row.url_name === topDealUrl }"
            :to="localePath('/set/' + row.url_name)"
            @click="onSetNav(row, 'mobile_card')"
          >
            <div class="an-card__head">
              <img class="an-thumb" :src="assetUrl(row.thumb)" alt="" loading="lazy" @error="onImgError" />
              <div class="an-card__title">
                <div class="an-card__name">
                  {{ localItemName(row).replace(' Set', '') }}
                  <span v-if="row.url_name === topDealUrl" class="an-badge">{{ t('comparison.row.best') }}</span>
                </div>
                <small class="an-sub">
                  {{ t('comparison.row.parts', { n: row.partsCount }) }}
                  <span v-if="row.missingParts" class="an-warn">{{ t('comparison.row.unpriced', { n: row.missingParts }) }}</span>
                  {{ t('comparison.row.volSuffix', { vol: fmtPlat(row.set.volume) }) }}
                </small>
              </div>
              <i class="mdi mdi-chevron-right v-icon notranslate v-icon--size-default" style="color: var(--energy)" aria-hidden="true" />
            </div>
            <div class="an-card__verdict">
              <span class="pill" :class="verdict(row).cls">
                {{ verdict(row).label }}
                <b v-if="verdict(row).amount">{{ verdict(row).amount }}</b>
              </span>
            </div>
            <div class="an-card__blocks">
              <div class="an-block">
                <div class="an-block__lbl">{{ t('comparison.table.costToAcquire') }}</div>
                <div class="an-block__row"><span>{{ t('comparison.table.set') }}</span><b>{{ fmtQuote(row.acquire.setCost) }}</b></div>
                <div class="an-block__row"><span>{{ t('comparison.table.parts') }}</span><b>{{ fmtQuote(row.acquire.partsCost) }}</b></div>
              </div>
              <div class="an-block">
                <div class="an-block__lbl">{{ t('comparison.table.resaleValue') }}</div>
                <div class="an-block__row"><span>{{ t('comparison.table.set') }}</span><b>{{ fmtQuote(row.resale.setValue) }}</b></div>
                <div class="an-block__row">
                  <span>{{ t('comparison.table.parts') }}</span>
                  <b :class="deltaCls(row.resale.extra)">{{ fmtQuote(row.resale.partsValue) }}<template v-if="row.resale.extra !== null"> ({{ signed(row.resale.extra) }})</template></b>
                </div>
              </div>
            </div>
          </NuxtLink>
        </div>

        <div v-if="filtered.length > perPage" class="an-pager">
          <v-pagination v-model="page" :length="pageCount" :total-visible="$vuetify.display.xs ? 3 : mobile ? 5 : 9" color="var(--orokin)" @update:model-value="onPageChange"></v-pagination>
        </div>
      </client-only>
    </div>

    <client-only>

      <v-alert class="an-disclaimer bg-blue-darken-4" type="info" density="compact">
        {{ t('comparison.disclaimer') }}
      </v-alert>
    </client-only>
  </div>
</template>

<script setup lang="ts">
import { fetchMarketData } from '~/utils/market-fetch'
import { normalizeComparisonRow, compareKnownDescending, comparisonVerdictKey, comparisonStats } from '~/utils/comparison-pricing'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useDisplay } from 'vuetify'

const { t } = useI18n()
const localePath = useLocalePath()
const { trackSearch, trackFilter, trackSort, trackAction } = useAnalytics()
const { localItemName } = useLocalizedName()
const base = useApiBase()

const { data, error } = await useAsyncData('sets-comparison', () =>
  fetchMarketData<{ sets: any[] }>(`${base}/sets_comparison`),
)
// preserve old try/catch -> loadError intent
const loadError = computed(() => !!error.value)
const sets = computed<any[]>(() => (data.value?.sets || []).map(normalizeComparisonRow))

const { mobile } = useDisplay()

const search = ref('')
const minVolume = ref(0)
const category = ref('All')
const sortKey = ref('dealPct')
const onlyPartsCheaper = ref(false)
const onlyResellHigher = ref(false)
const page = ref(1)
const perPage = 20

const placeholderImg =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='44' height='44'%3E%3Crect width='44' height='44' rx='8' fill='%232a2a3d'/%3E%3Cpath d='M22 11 L31 22 L22 33 L13 22 Z' fill='none' stroke='%234fb3bf' stroke-width='2' opacity='0.75'/%3E%3C/svg%3E"

const sortOptions = computed(() => [
  { title: t('comparison.sort.dealPct'), value: 'dealPct' },
  { title: t('comparison.sort.dealPlat'), value: 'dealPlat' },
  { title: t('comparison.sort.resale'), value: 'resale' },
  { title: t('comparison.sort.volume'), value: 'volume' },
  { title: t('comparison.sort.name'), value: 'name' },
])

function assetUrl(thumb: string): string {
  return 'https://warframe.market/static/assets/' + (thumb || '')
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
  if (t.includes('archwing')) return 'Archwing'
  return 'Other'
}
function fmtPlat(n: number): string {
  return Math.round(Number(n) || 0).toLocaleString('en-US')
}
function fmtQuote(n: number | null): string {
  return n === null ? t('comparison.unavailable') : fmtPlat(n) + 'p'
}
function fmtDifference(n: number | null): string {
  return n === null ? t('comparison.unavailable') : signed(n) + 'p'
}
function fmtPct(n: number | null): string {
  if (n === null) return '—'
  const v = Number(n) || 0
  return `${v > 0 ? '+' : ''}${v.toFixed(0)}%`
}
function signed(n: number): string {
  const v = Math.round(Number(n) || 0)
  return `${v > 0 ? '+' : ''}${v.toLocaleString('en-US')}`
}
function deltaCls(n: number | null): string {
  if (n === null) return 'flat'
  if (n > 0.5) return 'up'
  if (n < -0.5) return 'down'
  return 'flat'
}
function verdict(row: any): { label: string; amount: string; cls: string } {
  if (comparisonVerdictKey(row) === 'unavailable') {
    return { label: t('comparison.incomplete'), amount: '', cls: 'pill--even' }
  }
  const save = row.acquire.save
  if (save > 0.5) {
    return {
      label: t('comparison.verdict.buyParts'),
      amount: t('comparison.verdict.saveAmount', { plat: fmtPlat(save), pct: fmtPct(row.acquire.savePct) }),
      cls: 'pill--good',
    }
  }
  if (save < -0.5) {
    return {
      label: t('comparison.verdict.buySet'),
      amount: t('comparison.verdict.saveSet', { plat: fmtPlat(-save) }),
      cls: 'pill--alt',
    }
  }
  return { label: t('comparison.verdict.even'), amount: '', cls: 'pill--even' }
}

const categoryOptions = computed<string[]>(() => {
  const present = new Set<string>()
  for (const r of sets.value) present.add(categoryOf(r.tags))
  const order = ['Warframe', 'Primary', 'Secondary', 'Melee', 'Sentinel', 'Companion', 'Archwing', 'Other']
  return ['All', ...order.filter((c) => present.has(c))]
})

const filtered = computed<any[]>(() => {
  const q = (search.value || '').toString().trim().toLowerCase()
  const minV = Number(minVolume.value) || 0
  const list = sets.value.filter((r) => {
    if (q && !(r.item_name.toLowerCase().includes(q) || localItemName(r).toLowerCase().includes(q))) return false
    if (category.value !== 'All' && categoryOf(r.tags) !== category.value) return false
    if ((r.set.volume || 0) < minV) return false
    if (onlyPartsCheaper.value && (r.acquire.save === null || r.acquire.save <= 0)) return false
    if (onlyResellHigher.value && (r.resale.extra === null || r.resale.extra <= 0)) return false
    return true
  })
  const dir = (a: number, b: number) => b - a
  const sorters: Record<string, (a: any, b: any) => number> = {
    dealPct: (a, b) => compareKnownDescending(a.acquire.savePct, b.acquire.savePct),
    dealPlat: (a, b) => compareKnownDescending(a.acquire.save, b.acquire.save),
    resale: (a, b) => compareKnownDescending(a.resale.extra, b.resale.extra),
    volume: (a, b) => dir(a.set.volume || 0, b.set.volume || 0),
    name: (a, b) => a.item_name.localeCompare(b.item_name),
  }
  return list.slice().sort(sorters[sortKey.value] || sorters.dealPct)
})

// SSR-only crawlable snapshot for <SeoFallbackTable> (see that component for
// why): top 40 of the same filtered+sorted list the live table renders, so
// the fallback matches whatever default state (all sets, sorted by best
// parts-deal %) the page opens on server-side.
const fallbackRows = computed(() =>
  filtered.value.slice(0, 40).map((row) => ({
    key: row.url_name,
    href: localePath('/set/' + row.url_name),
    name: localItemName(row).replace(' Set', ''),
    cells: [
      fmtQuote(row.acquire.setCost),
      fmtQuote(row.acquire.partsCost),
      fmtQuote(row.resale.partsValue),
      fmtPlat(row.set.volume),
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
  for (const r of sets.value) {
    if (r.acquire.save !== null && r.acquire.save > 0 && (!best || r.acquire.save > best.acquire.save)) best = r
  }
  return best
})
const topDealUrl = computed<string>(() => {
  let best: any = null
  for (const r of filtered.value) {
    if (r.acquire.save !== null && r.acquire.save > 0 && (!best || r.acquire.savePct > best.acquire.savePct)) best = r
  }
  return best ? best.url_name : ''
})
const stats = computed(() => comparisonStats(sets.value))

usePageReset(filtered, page, pageCount)

// --- Analytics -------------------------------------------------------------
// Both free-text fields re-filter on every keystroke, so they are reported only
// once typing settles instead of once per character.
const TRACK_DEBOUNCE_MS = 700
let searchTimer: ReturnType<typeof setTimeout> | undefined
let volumeTimer: ReturnType<typeof setTimeout> | undefined

watch(search, (term) => {
  if (searchTimer) clearTimeout(searchTimer)
  const q = (term || '').toString().trim()
  if (!q) return
  searchTimer = setTimeout(() => trackSearch(q, filtered.value.length), TRACK_DEBOUNCE_MS)
})

watch(minVolume, (v) => {
  if (volumeTimer) clearTimeout(volumeTimer)
  volumeTimer = setTimeout(() => trackFilter('min_volume', Number(v) || 0), TRACK_DEBOUNCE_MS)
})

onBeforeUnmount(() => {
  // A pending hit would otherwise land after navigation and be attributed to
  // whatever page the user moved to.
  if (searchTimer) clearTimeout(searchTimer)
  if (volumeTimer) clearTimeout(volumeTimer)
})

// Direction is not user-controllable here (each key has one fixed order).
function onSortChange(value: any) {
  trackSort(String(value ?? ''))
}
function onCategoryChange(value: any) {
  trackFilter('category', String(value ?? 'All'))
}
function onFilterToggle(name: string, value: any) {
  trackFilter(name, !!value)
}
function onPageChange(value: any) {
  trackAction('paginate', { page: Number(value) || 1 })
}

// The rendered verdict label is localized, so the analytics dimension uses a
// stable key derived from the same threshold `verdict()` uses.
function verdictKey(row: any): string {
  return comparisonVerdictKey(row)
}
// /set is an internal route, so the global outbound-click listener never sees
// these — this is the only signal that the ledger sent someone to a set page.
function onSetNav(row: any, source: string) {
  trackAction('set_page_nav', { item_name: row?.item_name, verdict: verdictKey(row), source })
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

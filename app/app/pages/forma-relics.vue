<!-- /forma-relics — "Which relics drop Forma Blueprints" board. Derived from the
     shared /relics_ev payload via useFormaRelics; default shows only currently-
     dropping (non-vaulted) relics. Each relic → exact farm nodes via the shared
     DropLocationsDialog. Cross-links the Forma guide + the star-chart Forma
     preset. -->
<template>
  <div class="an">
    <div class="an-console">
      <!-- Keep the explanation and contextual links visible before the board hydrates. -->
      <header class="an-hero">
        <div class="an-hero__text">
          <div class="an-eyebrow">{{ t('formaRelics.eyebrow') }}</div>
          <i18n-t keypath="formaRelics.title" tag="h1" class="an-title" scope="global">
            <template #forma><span class="accent-a">Forma</span></template>
          </i18n-t>
          <p class="an-lede">{{ t('formaRelics.lede') }}</p>
          <div class="fr-hero-cta">
            <NuxtLink :to="localePath('/guides/forma')" class="fr-cta">
              <v-icon size="16">mdi-book-open-page-variant-outline</v-icon> {{ t('formaRelics.cta.guide') }}
            </NuxtLink>
            <NuxtLink :to="localePath('/star-chart-3d?forma=1')" class="fr-cta fr-cta--map">
              <v-icon size="16">mdi-map-marker-radius</v-icon> {{ t('formaRelics.cta.map') }}
            </NuxtLink>
          </div>
        </div>
      </header>

      <MarketTool :ready="ready" :failed="loadError" :kept="!!fallbackRows.length" @retry="retry">
        <template #fallback>
          <SeoFallbackTable
            :caption="t('formaRelics.caption')"
            :name-label="t('formaRelics.table.relic')"
            :columns="[t('formaRelics.table.reward'), t('formaRelics.table.odds'), t('formaRelics.table.status')]"
            :rows="fallbackRows"
          />
        </template>

        <!-- Stats -->
        <div class="an-stats">
          <div class="an-stat">
            <div class="an-stat__num is-good">{{ stats.dropping }}</div>
            <div class="an-stat__lbl">{{ t('formaRelics.stats.dropping') }}</div>
          </div>
          <div class="an-stat">
            <div class="an-stat__num is-gold">{{ stats.doubleDropping }}</div>
            <div class="an-stat__lbl">{{ t('formaRelics.stats.double') }}</div>
          </div>
          <div class="an-stat">
            <div class="an-stat__num is-alt">{{ stats.vaulted }}</div>
            <div class="an-stat__lbl">{{ t('formaRelics.stats.vaulted') }}</div>
          </div>
          <div class="an-stat">
            <div class="an-stat__num">{{ stats.total }}</div>
            <div class="an-stat__lbl">{{ t('formaRelics.stats.total') }}</div>
          </div>
        </div>

        <!-- Filters -->
        <section class="an-filters">
          <div class="an-filters__row">
            <v-text-field
              v-model="search"
              density="compact"
              hide-details
              clearable
              prepend-inner-icon="mdi-magnify"
              :label="t('relicFarming.filters.search')"
              placeholder="Lith C7"
              persistent-placeholder
              class="an-search"
            ></v-text-field>
            <v-select
              v-model="sortKey"
              :items="sortOptions"
              item-title="text"
              item-value="value"
              density="compact"
              hide-details
              :label="t('relicFarming.filters.sortBy')"
              class="an-field"
              style="flex: 0 1 220px"
              @update:model-value="onSort"
            ></v-select>
          </div>

          <v-chip-group v-model="tier" mandatory column class="an-cats" @update:model-value="onTier" selected-class="an-chip--on">
            <v-chip v-for="tv in tierOptions" :key="tv" :value="tv" role="button" :aria-pressed="tier === tv" size="small">
              {{ tv === 'All' ? t('relicFarming.filters.allTiers') : tv }}
            </v-chip>
          </v-chip-group>

          <div class="an-toggles">
            <v-switch
              v-model="droppingOnly"
              hide-details
              density="compact"
              inset
              color="var(--teal)"
              :label="t('relicFarming.toggles.dropping')"
              class="an-toggle"
              @update:model-value="onToggle('dropping_only', $event)"
            ></v-switch>
            <v-switch
              v-model="doubleOnly"
              hide-details
              density="compact"
              inset
              color="var(--gold)"
              :label="t('formaRelics.onlyDouble')"
              class="an-toggle"
              @update:model-value="onToggle('double_forma_only', $event)"
            ></v-switch>
          </div>

          <div class="an-count">
            {{ t('formaRelics.count', { n: filtered.length }, filtered.length) }}
            <span v-if="hiddenVaulted" class="an-hidden">{{ t('formaRelics.hidden', { n: hiddenVaulted }) }}</span>
          </div>
        </section>

        <v-alert v-if="loadError" type="error" density="compact" class="ma-4">
          {{ t('formaRelics.error') }}
        </v-alert>
        <div v-else-if="!filtered.length" class="an-empty">{{ t('formaRelics.empty') }}</div>

        <!-- Desktop table -->
        <div v-else-if="!isMobile" class="an-tablewrap">
          <table class="an-table">
            <thead>
              <tr>
                <th class="col-name">{{ t('formaRelics.table.relic') }}</th>
                <th>{{ t('formaRelics.table.reward') }}</th>
                <th>{{ t('formaRelics.table.odds') }}</th>
                <th>{{ t('formaRelics.table.status') }}</th>
                <th class="col-drops">{{ t('formaRelics.table.where') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="f in paged" :key="f.row.url_name">
                <td class="col-name">
                  <nuxt-link class="an-name" :to="localePath('/relic/' + f.row.url_name)">
                    <img class="an-thumb" :src="relicThumb(f.row)" alt="" loading="lazy" @error="onImgError" />
                    <span>
                      {{ localName('items', f.row.url_name, f.row.relicName) }}
                      <small class="an-sub">{{ f.row.tier }} · {{ t('relicFarming.row.drops', { n: f.row.rewards.length }) }}</small>
                    </span>
                  </nuxt-link>
                </td>
                <td>
                  <span class="fr-forma" :class="f.count === 2 ? 'fr-forma--2' : 'fr-forma--1'">
                    <i class="mdi mdi-vector-triangle v-icon notranslate" style="font-size: 15px" aria-hidden="true" />
                    {{ f.count }}× Forma
                    <small>{{ tagName(f.rarity.toLowerCase()) }}</small>
                  </span>
                </td>
                <td class="an-num">{{ fmtPct(f.intactChance) }}%</td>
                <td>
                  <span class="fr-status" :class="'fr-status--' + f.status">{{ statusLabel(f.status) }}</span>
                </td>
                <td class="col-drops">
                  <button class="an-drops" :title="t('relicFarming.row.farmTip')" @click="openDrops(f.row)">
                    <i class="mdi mdi-map-marker-radius-outline v-icon notranslate" style="font-size: 18px" aria-hidden="true" />
                    <span>{{ t('formaRelics.table.nodes') }}</span>
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Mobile cards -->
        <div v-else class="an-cards">
          <div v-for="f in paged" :key="f.row.url_name" class="an-card">
            <div class="an-card__head">
              <nuxt-link class="an-name" :to="localePath('/relic/' + f.row.url_name)">
                <img class="an-thumb" :src="relicThumb(f.row)" alt="" loading="lazy" @error="onImgError" />
                <div class="an-card__title">
                  <div class="an-card__name">{{ localName('items', f.row.url_name, f.row.relicName) }}</div>
                  <small class="an-sub">{{ f.row.tier }} · {{ t('relicFarming.row.drops', { n: f.row.rewards.length }) }}</small>
                </div>
              </nuxt-link>
              <span class="fr-status" :class="'fr-status--' + f.status">{{ statusLabel(f.status) }}</span>
            </div>
            <div class="an-card__row">
              <span class="fr-forma" :class="f.count === 2 ? 'fr-forma--2' : 'fr-forma--1'">
                <i class="mdi mdi-vector-triangle v-icon notranslate" style="font-size: 15px" aria-hidden="true" /> {{ f.count }}× Forma <small>{{ tagName(f.rarity.toLowerCase()) }}</small>
              </span>
              <span class="fr-odds">{{ t('formaRelics.table.odds') }}: {{ fmtPct(f.intactChance) }}%</span>
              <button class="an-drops" @click="openDrops(f.row)">
                <i class="mdi mdi-map-marker-radius-outline v-icon notranslate" style="font-size: 18px" aria-hidden="true" /><span>{{ t('relicsValue.dialog.dropsTitle') }}</span>
              </button>
            </div>
          </div>
        </div>

        <div v-if="filtered.length > perPage" class="an-pager">
          <v-pagination v-model="page" :length="pageCount" :total-visible="$vuetify.display.xs ? 3 : isMobile ? 5 : 9" color="var(--gold)" @update:model-value="onPage"></v-pagination>
        </div>
      </MarketTool>

      <!-- How to run them -->
      <section class="fr-note">
        <div class="an-eyebrow">{{ t('formaRelics.how.title') }}</div>
        <ul class="fr-note__list">
          <li v-for="tip in ['slot', 'squad', 'fissure']" :key="tip">
            <b>{{ t(`formaRelics.how.${tip}.title`) }}</b> {{ t(`formaRelics.how.${tip}.text`) }}
          </li>
        </ul>
        <NuxtLink :to="localePath('/guides/forma')" class="fr-cta">
          <v-icon size="16">mdi-book-open-page-variant-outline</v-icon> {{ t('formaRelics.cta.read') }}
        </NuxtLink>
      </section>
    </div>

    <client-only>
      <v-alert class="an-disclaimer" color="blue-darken-4" type="info" density="compact">
        {{ t('formaRelics.disclaimer') }}
      </v-alert>

      <DropLocationsDialog v-model="dropsDialog" :item-name="dropsRelic" :thumb="dropsThumb" />
    </client-only>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useDisplay } from 'vuetify'
import { useFormaRelics, type FormaRelic, type FormaStatus } from '~/composables/useFormaRelics'
import type { RelicRow } from '~/composables/useRelicValue'

const { trackAction, trackDialog, trackFilter, trackSearch, trackSort } = useAnalytics()
const { t } = useI18n()
const { tagName } = useItemTag()
const { localName } = useLocalizedName()
const { itemThumb } = useItemThumb()
const localePath = useLocalePath()
const { mobile } = useDisplay()
const isMobile = computed(() => mobile.value)

const { formaRelics, loadError, ready, retry } = useFormaRelics()

// UI state
const search = ref('')
const tier = ref('All')
const sortKey = ref('forma')
const droppingOnly = ref(true)
const doubleOnly = ref(false)
const page = ref(1)
const perPage = 24

const dropsDialog = ref(false)
const dropsRelic = ref('')
const dropsThumb = ref('')

const placeholderImg =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='44' height='44'%3E%3Crect width='44' height='44' rx='8' fill='%232a2a3d'/%3E%3Cpath d='M22 11 L31 22 L22 33 L13 22 Z' fill='none' stroke='%234fb3bf' stroke-width='2' opacity='0.75'/%3E%3C/svg%3E"

const sortOptions = computed(() =>
  ['forma', 'odds', 'tier', 'name'].map((value) => ({ text: t(`formaRelics.sort.${value}`), value })),
)

const TIER_ORDER = ['Lith', 'Meso', 'Neo', 'Axi', 'Requiem']
const tierOptions = computed<string[]>(() => {
  const present = new Set<string>()
  for (const f of formaRelics.value) present.add(f.row.tier)
  return ['All', ...TIER_ORDER.filter((t) => present.has(t))]
})

function statusLabel(s: FormaStatus): string {
  return t(`formaRelics.status.${s}`)
}

const matched = computed<FormaRelic[]>(() => {
  const q = search.value.trim().toLowerCase()
  return formaRelics.value.filter((f) => {
    if (q && !(f.row.relicName.toLowerCase().includes(q) || localName('items', f.row.url_name, f.row.relicName).toLowerCase().includes(q))) return false
    if (tier.value !== 'All' && f.row.tier !== tier.value) return false
    return true
  })
})

const hiddenVaulted = computed<number>(() =>
  droppingOnly.value ? matched.value.filter((f) => f.status !== 'dropping').length : 0,
)

const filtered = computed<FormaRelic[]>(() => {
  const list = matched.value.filter((f) => {
    if (droppingOnly.value && f.status !== 'dropping') return false
    if (doubleOnly.value && f.count < 2) return false
    return true
  })
  const byName = (a: FormaRelic, b: FormaRelic) => a.row.relicName.localeCompare(b.row.relicName)
  const tierRank = (t: string) => {
    const i = TIER_ORDER.indexOf(t)
    return i === -1 ? TIER_ORDER.length : i
  }
  const sorters: Record<string, (a: FormaRelic, b: FormaRelic) => number> = {
    forma: (a, b) => b.count - a.count || b.intactChance - a.intactChance || byName(a, b),
    odds: (a, b) => b.intactChance - a.intactChance || b.count - a.count || byName(a, b),
    tier: (a, b) => tierRank(a.row.tier) - tierRank(b.row.tier) || byName(a, b),
    name: byName,
  }
  return list.slice().sort(sorters[sortKey.value] || sorters.forma)
})

// SSR-only crawlable snapshot for <SeoFallbackTable> (see that component for
// why): top 150 of the same default-filtered, default-sorted `filtered` list
// the live board renders, fed by useFormaRelics' SSR-safe useAsyncData fetch.
const fallbackRows = useOpeningView('forma-relics', () => ready.value, () =>
  filtered.value.slice(0, 40).map((f) => ({
    key: f.row.url_name,
    href: localePath('/relic/' + f.row.url_name),
    name: localName('items', f.row.url_name, f.row.relicName),
    cells: [`${f.count}× Forma`, `${fmtPct(f.intactChance)}%`, statusLabel(f.status)],
  })),
)

const stats = computed(() => {
  const all = formaRelics.value
  const dropping = all.filter((f) => f.status === 'dropping')
  return {
    total: all.length,
    dropping: dropping.length,
    doubleDropping: dropping.filter((f) => f.count === 2).length,
    vaulted: all.filter((f) => f.status === 'vaulted').length,
  }
})

const pageCount = computed(() => Math.max(1, Math.ceil(filtered.value.length / perPage)))
const paged = computed<FormaRelic[]>(() => {
  const start = (page.value - 1) * perPage
  return filtered.value.slice(start, start + perPage)
})

usePageReset(filtered, page, pageCount)

// Searching re-filters on every keystroke, so report only what the user settled
// on — and with the resulting row count, which is what makes "searched, found
// nothing" answerable.
let searchTimer: ReturnType<typeof setTimeout> | null = null
watch(search, (q) => {
  if (searchTimer) clearTimeout(searchTimer)
  const term = (q || '').toString().trim()
  if (!term) return
  searchTimer = setTimeout(() => trackSearch(term, filtered.value.length), 800)
})
onUnmounted(() => {
  // A pending timer would otherwise be attributed to whatever page came next.
  if (searchTimer) clearTimeout(searchTimer)
})

// --- analytics hooks (tracking only; none of these touch page state) ---
function onTier(v: any) {
  trackFilter('tier', v)
}
function onToggle(name: string, v: any) {
  trackFilter(name, !!v)
}
function onSort(v: any) {
  trackSort(v)
}
function onPage(n: number) {
  trackAction('paginate', { page: n })
}

function relicThumb(relic: RelicRow): string {
  return itemThumb({ urlName: relic.url_name, itemName: relic.relicName, thumb: relic.thumb })
}
function onImgError(e: Event) {
  const img = e.target as HTMLImageElement & { dataset: DOMStringMap }
  if (!img || img.dataset.fallback) return
  img.dataset.fallback = '1'
  img.src = placeholderImg
}
function openDrops(relic: RelicRow) {
  // The drop index stores a relic's mission drops under its full item name
  // ("Axi S8 Relic"), but /relics_ev supplies the bare display label
  // ("Axi S8") and DropLocationsDialog's matchKeys strips "Blueprint"/"Set"
  // but not "Relic". Pass the suffixed item name so the nodes actually resolve.
  const rn = (relic.relicName || '').trim()
  dropsRelic.value = /relic$/i.test(rn) ? rn : `${rn} Relic`
  dropsThumb.value = relic.thumb || ''
  dropsDialog.value = true
  trackDialog('drop_locations', { item_name: dropsRelic.value })
}
function fmtPct(n: number): string {
  const v = Number(n) || 0
  return v >= 10 ? v.toFixed(0) : v.toFixed(2).replace(/\.?0+$/, '')
}

// Hide the global loading spinner once mounted (project rule).
function finishLoading(attempt = 0) {
  nextTick(() => {
    const el = document.getElementById('spinner-wrapper')
    if (el) el.style.display = 'none'
    else if (attempt < 20) finishLoading(attempt + 1)
  })
}
onMounted(() => finishLoading())
</script>

<style scoped>
.fr-hero-cta {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 14px;
}
.fr-cta {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-family: 'Rajdhani', sans-serif;
  font-weight: 700;
  font-size: 0.82rem;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  text-decoration: none;
  color: var(--gold-ink);
  border: 1px solid rgba(var(--gold-rgb), 0.45);
  background: rgba(var(--gold-rgb), 0.08);
  padding: 8px 14px;
  clip-path: polygon(7px 0, 100% 0, 100% calc(100% - 7px), calc(100% - 7px) 100%, 0 100%, 0 7px);
  transition: background 0.15s ease, color 0.15s ease;
}
.fr-cta:hover {
  background: rgba(var(--gold-rgb), 0.18);
  color: #fff2cf;
}
.fr-cta--map {
  color: var(--energy-ink);
  border-color: rgba(var(--teal-rgb), 0.5);
  background: rgba(var(--teal-rgb), 0.08);
}
.fr-cta--map:hover {
  background: rgba(var(--teal-rgb), 0.18);
  color: var(--energy-pale);
}

/* Forma reward badge */
.fr-forma {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-family: 'Rajdhani', sans-serif;
  font-weight: 700;
  font-size: 0.9rem;
  color: var(--gold-ink);
  white-space: nowrap;
}
.fr-forma small {
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: var(--ash);
}
.fr-forma--2 {
  color: var(--energy-ink);
}
.fr-forma--2 small {
  color: var(--teal);
}
.fr-forma .v-icon {
  color: currentColor;
}

.fr-odds {
  font-variant-numeric: tabular-nums;
  color: var(--silver);
  font-size: 0.84rem;
}

/* status pill */
.fr-status {
  display: inline-block;
  font-family: 'Rajdhani', sans-serif;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  padding: 2px 8px;
  border-radius: 4px;
  white-space: nowrap;
}
.fr-status--dropping {
  color: #7fe0b0;
  background: rgba(var(--gain-rgb), 0.14);
  border: 1px solid rgba(var(--gain-rgb), 0.4);
}
.fr-status--vaulted {
  color: var(--silver);
  background: rgba(var(--steel-rgb), 0.16);
  border: 1px solid rgba(var(--steel-rgb), 0.4);
}
.fr-status--resurgence {
  color: var(--violet-pale);
  background: rgba(var(--violet-rgb), 0.16);
  border: 1px solid rgba(var(--violet-rgb), 0.42);
}

/* drops button */
.an-drops {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--teal);
  background: transparent;
  border: 1px solid rgba(var(--teal-rgb), 0.35);
  border-radius: 6px;
  padding: 5px 10px;
  font-family: 'Rajdhani', sans-serif;
  font-size: 0.76rem;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  cursor: pointer;
  transition: color 0.15s ease, border-color 0.15s ease, background 0.15s ease;
}
.an-drops:hover {
  color: var(--gold);
  border-color: rgba(var(--gold-rgb), 0.5);
  background: rgba(var(--gold-rgb), 0.08);
}
.col-drops {
  text-align: right;
  white-space: nowrap;
}

.an-toggles {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 20px;
  margin-top: 4px;
}
.an-toggle {
  flex: 0 0 auto;
}
.an-toggle :deep(.v-label) {
  font-size: 0.8rem;
  color: var(--silver);
  opacity: 1;
}
.an-hidden {
  color: var(--ash);
  font-size: 0.92em;
}

.fr-note {
  margin: 26px 4px 8px;
  border: 1px solid rgba(var(--gold-rgb), 0.22);
  border-left: 2px solid var(--gold);
  background: rgba(255, 255, 255, 0.015);
  padding: 16px 18px;
}
.fr-note__list {
  margin: 10px 0 14px;
  padding-left: 18px;
  color: var(--moon);
  line-height: 1.6;
  font-size: 0.94rem;
}
.fr-note__list li {
  margin-bottom: 6px;
}
.fr-note__list b {
  color: var(--gold-ink);
}

/* mobile card extras */
.an-card__row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px 14px;
  margin-top: 10px;
}
.an-card__row .an-drops {
  margin-left: auto;
}
</style>

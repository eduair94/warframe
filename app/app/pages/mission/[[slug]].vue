<!-- /mission — hub (searchable drop-source table) and /mission/<slug> — detail
     (farm value first, then node facts, then "how to get here"). Data-driven from
     WFCD via /missions + /mission/:slug; curated access notes merged client-side. -->
<template>
  <div class="an ms">
    <h1 class="ms-sr">{{ slug ? displayTitle : t('mission.hubTitle') }}</h1>

    <!-- ===== DETAIL ===== -->
    <template v-if="slug">
      <div v-if="detailError || !detail" class="an-console ms-state">
        <p>{{ detailError ? t('marketFreshness.loadError') : t('mission.notFound', { slug: prettify(slug) }) }}</p>
        <nuxt-link :to="localePath('/mission')">{{ t('mission.browseAll') }} →</nuxt-link>
      </div>

      <div v-else class="an-console ms-detail">
        <header class="an-hero">
          <div class="an-hero__text">
            <div class="an-eyebrow">{{ detail.planet }}</div>
            <h2 class="an-title accent-a">{{ detail.location }}</h2>
            <p class="an-lede">
              <span v-if="detail.gameMode && detail.gameMode !== 'Normal'" class="ms-badge">{{ detail.gameMode }}</span>
              <span v-if="detail.node?.missionType">{{ detail.node.missionType }}</span>
            </p>
          </div>
          <div class="an-hero__deal">
            <div class="an-hero__deal-label">{{ t('mission.bestValue') }}</div>
            <div class="an-hero__deal-plat">{{ fmtPlat(detail.bestValue) }}p</div>
          </div>
        </header>

        <!-- Missing metadata doesn't imply the mission has no Star Chart node. -->
        <div v-if="detail.node" class="an-stats">
          <div class="an-stat">
            <div class="an-stat__num">{{ detail.node.faction }}</div>
            <div class="an-stat__lbl">{{ t('mission.faction') }}</div>
          </div>
          <div class="an-stat">
            <div class="an-stat__num">{{ detail.node.missionType }}</div>
            <div class="an-stat__lbl">{{ t('mission.missionType') }}</div>
          </div>
          <div class="an-stat">
            <div class="an-stat__num is-alt">
              {{ detail.node.minLevel }}–{{ detail.node.maxLevel }}
            </div>
            <div class="an-stat__lbl">{{ t('mission.enemyLevel') }}</div>
          </div>
          <div class="an-stat">
            <div class="an-stat__num is-gold">
              {{ detail.node.steelPath.minLevel }}–{{ detail.node.steelPath.maxLevel }}
            </div>
            <div class="an-stat__lbl">{{ t('mission.steelPath') }}</div>
          </div>
        </div>

        <!-- Rewards -->
        <section class="ms-rewards">
          <h3 class="ms-h3">{{ t('mission.rewards') }}</h3>
          <div v-for="(rot, ri) in detail.rotations" :key="'rot' + ri" class="ms-rot">
            <div v-if="rot.rotation" class="ms-rot__lbl">{{ t('mission.rotation', { r: rot.rotation }) }}</div>
            <ul class="ms-list">
              <li v-for="(rw, wi) in rot.rewards" :key="'rw' + wi" class="ms-row">
                <img class="an-thumb" :src="itemThumb({ itemName: rw.itemName, thumb: rw.thumb, urlName: rw.url_name })" alt="" @error="onImgError" />
                <button class="ms-row__name" type="button" @click="openDrops(rw)">{{ localName('items', rw.url_name, rw.itemName) }}</button>
                <span class="ms-row__chance"><i class="ms-dot" :style="{ background: rarityColor(rw.rarity) }"></i>{{ fmtChance(rw.chance) }}%</span>
                <span class="ms-row__plat">{{ rw.tradeable ? priceOrDash(rw.price, fmtPlat) : '—' }}</span>
              </li>
            </ul>
            <p v-if="!rot.rewards.length" class="an-empty">{{ t('mission.noRewards') }}</p>
          </div>
        </section>

        <!-- How to get here (curated) -->
        <section v-if="note" class="ms-note">
          <h3 class="ms-h3">{{ t('mission.howToGet') }}</h3>
          <p class="ms-note__access">{{ note.access }}</p>
          <ul v-if="note.tips?.length" class="ms-note__tips">
            <li v-for="(tip, ti) in note.tips" :key="'tip' + ti">{{ tip }}</li>
          </ul>
          <div v-if="note.related?.length" class="ms-note__rel">
            <span class="ms-note__rel-lbl">{{ t('mission.relatedLinks') }}</span>
            <nuxt-link v-for="(r, xi) in note.related" :key="'rel' + xi" :to="localePath(r.to)" class="an-chip">{{ r.label }}</nuxt-link>
          </div>
        </section>

        <footer class="ms-foot">
          <nuxt-link :to="localePath('/mission')" class="ms-link">← {{ missionHub.title }}</nuxt-link>
          <a v-if="wikiHref" :href="wikiHref" target="_blank" rel="noopener noreferrer" class="ms-foot__wiki">{{ t('mission.wiki') }} ↗</a>
        </footer>
      </div>
    </template>

    <!-- ===== HUB ===== -->
    <template v-else>
      <div class="an-console ms-hub">
        <header class="an-hero">
          <div class="an-hero__text">
            <div class="an-eyebrow">{{ t('mission.eyebrow') }}</div>
            <h2 class="an-title">{{ t('mission.hubTitle') }}</h2>
            <p class="an-lede">{{ t('mission.hubLede') }}</p>
          </div>
        </header>
        <div class="an-filters"><div class="an-filters__row">
          <v-text-field v-model="q" density="compact" hide-details clearable prepend-inner-icon="mdi-magnify" :aria-label="t('mission.searchPlaceholder')" :placeholder="t('mission.searchPlaceholder')" class="an-search"></v-text-field>
        </div></div>
        <div v-if="!rows.length" class="an-empty">
          <p v-if="listStatus !== 'pending'" role="alert">{{ t('marketFreshness.loadError') }}</p>
          <v-btn variant="outlined" :loading="listStatus === 'pending'" @click="reloadList()">{{ t('assistant.retry') }}</v-btn>
        </div>
        <p v-else-if="!filteredRows.length" class="an-empty" role="status">{{ t('mission.noMatch', { q: q.trim() }) }}</p>
        <div v-else class="an-tablewrap">
          <table class="an-table is-stack">
            <thead><tr>
              <th class="col-name">{{ t('mission.col.node') }}</th>
              <th>{{ t('mission.col.planet') }}</th>
              <th>{{ t('mission.col.type') }}</th>
              <th v-if="hasFaction">{{ t('mission.col.faction') }}</th>
              <th v-if="hasLevels">{{ t('mission.col.level') }}</th>
              <th class="an-num">{{ t('mission.col.value') }}</th>
            </tr></thead>
            <tbody>
              <tr v-for="row in paged" :key="row.slug">
                <td class="col-name"><nuxt-link :to="localePath('/mission/' + row.slug)" class="ms-link">{{ row.location }}</nuxt-link></td>
                <td :data-label="t('mission.col.planet')">{{ row.planet }}</td>
                <td :data-label="t('mission.col.type')">{{ row.missionType || (row.gameMode !== 'Normal' ? row.gameMode : '—') }}</td>
                <td v-if="hasFaction" :data-label="t('mission.col.faction')">{{ row.faction || '—' }}</td>
                <td v-if="hasLevels" :data-label="t('mission.col.level')">{{ row.minLevel != null ? row.minLevel + '–' + row.maxLevel : '—' }}</td>
                <td class="an-num an-strong" :data-label="t('mission.col.value')">{{ fmtPlat(row.bestValue) }}p</td>
              </tr>
            </tbody>
          </table>
        </div>
        <!-- The links of the other pages, for readers without JavaScript. -->
        <client-only>
          <template #fallback>
            <SeoFallbackTable
              :caption="t('mission.hubTitle')"
              :name-label="t('mission.col.node')"
              :columns="[t('mission.col.planet'), t('mission.col.value')]"
              :rows="fallbackRows"
            />
          </template>
          <div v-if="filteredRows.length > perPage" class="an-pager">
            <v-pagination v-model="page" :length="pageCount" :total-visible="$vuetify.display.xs ? 3 : mobile ? 5 : 9" color="#d4af5a" @update:model-value="onPageChange"></v-pagination>
          </div>
        </client-only>
      </div>
    </template>

    <DropLocationsDialog v-model="dropsDialog" :item-name="dropsItem.itemName" :url-name="dropsItem.url_name" :thumb="dropsItem.thumb" />
  </div>
</template>

<script setup lang="ts">
import { useDisplay } from 'vuetify'
import { fetchMarketData } from '~/utils/market-fetch'
import { missionNote } from '~/data/missionNotes'

interface Reward { itemName: string; url_name: string; thumb: string; rarity: string; chance: number; price: number; tradeable: boolean }
interface Rotation { rotation: string | null; value: number; rewards: Reward[] }
interface Detail {
  slug: string; planet: string; location: string; gameMode: string; isEvent: boolean
  node: { faction: string; missionType: string; minLevel: number; maxLevel: number; steelPath: { minLevel: number; maxLevel: number }; wikiLink: string } | null
  rotations: Rotation[]; bestValue: number; indexable: boolean
}
interface ListRow { slug: string; planet: string; location: string; gameMode: string; faction: string | null; missionType: string | null; minLevel: number | null; maxLevel: number | null; bestValue: number; indexable: boolean }

const { t, locale } = useI18n()
const route = useRoute()
const localePath = useLocalePath()
const base = useApiBase() as string
const { localName } = useLocalizedName()
const { itemThumb } = useItemThumb()
const { mobile } = useDisplay()
const { trackAction } = useAnalytics()

const slug = computed(() => route.params.slug as string | undefined)

// The optional slug shares a page component. A deep link needs no hub rows; its empty
// answer has its own key, or the catalogue would take it for its own and never load.
const { data: listData, status: listStatus, refresh: reloadList } = await useAsyncData(() => (slug.value ? 'missions-unused' : 'missions'), async () => {
  if (slug.value) return { rows: [] }
  const r = await fetchMarketData<any>(`${base}/missions`)
  return r && Array.isArray(r.rows) ? r : { rows: [] }
})
const rows = computed<ListRow[]>(() => listData.value?.rows ?? [])
const hasFaction = computed(() => rows.value.some(row => row.faction))
const hasLevels = computed(() => rows.value.some(row => row.minLevel != null && row.maxLevel != null))
// Kept outside the page component: opening a mission and going back returns to the same place in the list.
const q = useState('mission-search', () => '')
const filteredRows = computed(() => {
  const s = (q.value || '').trim().toLowerCase()
  if (!s) return rows.value
  return rows.value.filter((r) =>
    [r.location, r.planet, r.missionType, r.gameMode, r.faction].join(' ').toLowerCase().includes(s),
  )
})
// All 450 rows at once were 68,000 px of cards on a phone.
const perPage = 50
const page = useState('mission-page', () => 1)
const pageCount = computed(() => Math.max(1, Math.ceil(filteredRows.value.length / perPage)))
const paged = computed(() => filteredRows.value.slice((page.value - 1) * perPage, page.value * perPage))
watch(q, () => { page.value = 1 })
onBeforeRouteLeave(() => {
  q.value = ''
  page.value = 1
})
const fallbackRows = computed(() =>
  rows.value.slice(perPage).map((r) => ({
    key: r.slug,
    href: localePath('/mission/' + r.slug),
    name: r.location,
    cells: [r.planet, priceOrDash(r.bestValue, fmtPlat)],
  })),
)
function onPageChange(p: number) {
  trackAction('page_change', { page: p, results_count: filteredRows.value.length })
}

// Detail
const { data: detail, error: detailErr } = await useAsyncData<Detail | null>(
  () => `mission-${slug.value || 'none'}`,
  async () => {
    if (!slug.value) return null
    const r = await fetchMarketData<any>(`${base}/mission/${encodeURIComponent(slug.value)}`)
    const statusCode = entityPayloadStatus('mission', r)
    if (statusCode !== 200) {
      throw createError({ statusCode, statusMessage: statusCode === 404 ? 'Mission not found' : 'Mission data temporarily unavailable' })
    }
    return r as Detail
  },
  { watch: [slug] },
)
if (import.meta.server && slug.value && !detail.value) {
  const event = useRequestEvent()
  if (event) setResponseStatus(event, detailErr.value?.statusCode === 404 ? 404 : 503)
}
const detailError = computed(() => !!detailErr.value && detailErr.value.statusCode !== 404)
const displayTitle = computed(() => (detail.value ? `${detail.value.location} — ${detail.value.planet}` : prettify(slug.value)))

const note = computed(() =>
  detail.value ? missionNote(detail.value.slug, detail.value.gameMode, detail.value.planet) : null,
)
const wikiHref = computed(() => (detail.value?.node ? nodeWikiUrl(detail.value.node.wikiLink) : ''))

// Thin pages need node facts, a useful reward table, or a curated note to be indexed.
const shouldIndex = computed(
  () => !slug.value || !!(detail.value && (detail.value.indexable || note.value)),
)

// SEO: runtime title from the node; robots noindex for thin activity pages.
const missionHub = computed(() => resolveSeo('/mission', locale.value))
const missionSeo = computed(() => {
  const mission = detail.value
  if (!slug.value || !mission) return missionHub.value
  const { location, planet, node, rotations } = mission
  const name = `${location} (${planet})`
  const facts = node
    ? [node.missionType, node.faction, `${node.minLevel}–${node.maxLevel}`, `Steel Path ${node.steelPath.minLevel}–${node.steelPath.maxLevel}`]
    : [mission.gameMode]
  // Show a sample from the actual table. Keep the rotation beside its drop
  // chance so the snippet never reads as an unconditional chance per run.
  const rotation = rotations.find((row) => row.rewards.length)
  if (rotation) {
    const rewards = rotation.rewards.slice(0, 2).map((reward) =>
      `${localName('items', reward.url_name, reward.itemName)} (${fmtChance(reward.chance)}%)`,
    )
    const label = [t('relicsValue.dialog.footer.dropTable'), rotation.rotation].filter(Boolean).join(' ')
    facts.push(`${label}: ${rewards.join(', ')}`)
  }
  return {
    title: `${name} — ${t('relicsValue.dialog.footer.dropTable')} | Warframe`,
    description: `${name} — ${facts.filter(Boolean).join(' · ')}`,
  }
})
useSeoPage({
  title: () => missionSeo.value.title,
  description: () => missionSeo.value.description,
})
useHead(() => (shouldIndex.value ? {} : { meta: [{ name: 'robots', content: 'noindex' }] }))

// Reused helpers
function prettify(s?: string) { return prettifySlug(s) }
function rarityColor(r: string): string {
  const k = (r || '').toLowerCase()
  if (k === 'legendary') return '#35d6d0'
  if (k === 'rare') return '#e7cf95'
  if (k === 'uncommon') return '#b6c0cc'
  return '#c08457'
}
function fmtChance(v: number) { return v >= 10 ? v.toFixed(0) : v.toFixed(2) }
function onImgError(e: Event) { (e.target as HTMLImageElement).src = THUMB_PLACEHOLDER }

// Drop dialog reuse
const dropsDialog = ref(false)
const dropsItem = ref<Partial<Reward>>({})
function openDrops(reward: Reward) { dropsItem.value = reward; dropsDialog.value = true }

onMounted(() => {
  const el = document.getElementById('spinner-wrapper')
  if (el) el.style.display = 'none'
})
</script>

<style scoped>
.ms-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
.ms-badge { display: inline-block; padding: 1px 8px; margin-right: 8px; border-radius: 4px; background: var(--orokin-dim); color: var(--gold-ink); font-family: var(--font-hud); font-size: 0.8rem; }
.ms-h3 { font-family: var(--font-display); color: var(--gold-ink); font-size: 1.1rem; margin: 24px 0 12px; }
.ms-rot__lbl { color: var(--energy); font-family: var(--font-hud); font-size: 0.85rem; margin: 12px 0 6px; }
.ms-list { list-style: none; margin: 0; padding: 0; }
.ms-row { display: grid; grid-template-columns: auto 1fr auto auto; align-items: center; gap: 12px; padding: 6px 0; border-bottom: 1px solid var(--line); }
.ms-row__name { background: none; border: none; color: var(--ink); text-align: left; cursor: pointer; font: inherit; padding: 0; min-height: 44px; }
.ms-row__name:hover { color: var(--energy-hi, var(--energy-hi)); }
.ms-row__chance { color: var(--ink-dim); font-family: var(--font-hud); }
.ms-row__plat { color: var(--gold-ink); font-family: var(--font-hud); min-width: 56px; text-align: right; }
.ms-dot { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-right: 6px; }
.ms-note__access { color: var(--ink); line-height: 1.6; }
.ms-note__tips { color: var(--ink-dim); }
.ms-note__rel { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-top: 12px; }
.ms-note__rel-lbl { color: var(--ink-dim); font-family: var(--font-hud); font-size: 0.85rem; }
.ms-rewards, .ms-note { padding-inline: 30px; }
@media (width < 700px) { .ms-rewards, .ms-note, .ms-foot { padding-inline: 16px !important; } }
.ms-foot { display: flex; flex-wrap: wrap; gap: 16px; margin-top: 24px; padding: 16px 30px 20px; border-top: 1px solid var(--orokin-line); }
.ms-foot__wiki { color: var(--energy); text-decoration: none; font-family: var(--font-hud); }
.ms-link, .ms-link:visited { color: var(--gold-ink); text-decoration: none; }
.ms-link:hover { color: var(--energy-hi, var(--energy-hi)); }
.ms-state { text-align: center; padding: 48px 16px; }
</style>

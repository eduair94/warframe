<!-- /baro: when Baro Ki'Teer comes, what he sells and what it is worth. The API follows the game (services/baro); this
     page asks it again every minute while he is here. -->
<template>
  <div class="an">
    <div class="an-console">
      <header class="an-hero">
        <div class="an-hero__text">
          <div class="an-eyebrow">{{ t('baro.eyebrow') }}</div>
          <h1 class="an-title">{{ t('baro.title') }}</h1>
          <p class="an-lede">{{ answer }}</p>
          <p class="an-lede ba-lede">{{ t('baro.lede') }}</p>
        </div>
        <BaroVisitCard :moment="moment" :now="now" />
      </header>

      <div v-if="!board" class="an-empty" role="alert">
        <p>{{ t('baro.failed') }}</p>
        <v-btn variant="outlined" @click="refresh()">{{ t('assistant.retry') }}</v-btn>
      </div>

      <template v-else>
        <p v-if="!board.live" class="an-note" role="status">{{ t('baro.stale') }}</p>

        <div class="an-stats">
          <div class="an-stat"><div class="an-stat__num">{{ stock.length }}</div><div class="an-stat__lbl">{{ t(current ? 'baro.stats.stockNow' : 'baro.stats.stockLast') }}</div></div>
          <div class="an-stat"><div class="an-stat__num is-good">{{ worthIt }}</div><div class="an-stat__lbl">{{ t('baro.stats.resell') }}</div></div>
          <div class="an-stat"><div class="an-stat__num is-gold">{{ board.market.ducatsPerPlatinum ?? '—' }}</div><div class="an-stat__lbl">{{ t('baro.stats.rate') }}</div></div>
          <div class="an-stat"><div class="an-stat__num is-alt">{{ effect ? percentText(effect.afterWeek, locale) : '—' }}</div><div class="an-stat__lbl">{{ t('baro.stats.drop') }}</div></div>
        </div>

        <div class="bk-grid">
          <section class="bk-panel">
            <h2>{{ t('baro.first.title') }}</h2>
            <p class="bk-sub">{{ t('baro.first.sub') }}</p>
            <BaroShortList :items="picks" :now="now" :here-slugs="hereSlugs" :note="(item) => t('baro.picks.' + item.slug)" />
          </section>

          <section v-if="current" class="bk-panel">
            <h2>{{ t('baro.resell.title') }}</h2>
            <p class="bk-sub">{{ t('baro.resell.sub') }}</p>
            <BaroShortList v-if="resell.length" :items="resell" :now="now" :note="resellNote" />
            <p v-else class="an-empty">{{ t('baro.resell.empty') }}</p>
          </section>
          <section v-else class="bk-panel">
            <h2>{{ t('baro.overdue.title') }}</h2>
            <p class="bk-sub">{{ t('baro.overdue.sub') }}</p>
            <BaroShortList :items="overdue" :now="now" :note="overdueNote" />
          </section>

          <section class="bk-panel bk-panel--wide">
            <h2>{{ current ? t('baro.stock.titleNow') : t('baro.stock.titleLast', { date: date(board.stock.date) }) }}</h2>
            <p class="bk-sub">{{ t(current ? 'baro.stock.subNow' : 'baro.stock.subLast') }}</p>
            <div class="an-filters__row ba-filters">
              <v-chip-group v-model="kind" mandatory column selected-class="an-chip--on" class="an-cats" @update:model-value="trackFilter('kind', String($event))">
                <v-chip v-for="option in kinds" :key="option" :value="option" role="button" :aria-pressed="kind === option">{{ t('baro.kind.' + option) }}</v-chip>
              </v-chip-group>
              <v-select v-model="sort" :items="sorts" :label="t('baro.sort.label')" density="compact" hide-details class="an-field" @update:model-value="trackSort(String($event))" />
            </div>
            <div class="an-tablewrap ba-table">
              <table class="an-table is-stack">
                <thead>
                  <tr>
                    <th class="col-name">{{ t('baro.col.item') }}</th>
                    <th>{{ t('baro.col.ducats') }}</th>
                    <th>{{ t('baro.col.credits') }}</th>
                    <th class="grp-b">{{ t('baro.col.ducatCost') }}</th>
                    <th class="grp-a">{{ t('baro.col.players') }}</th>
                    <th>{{ t('baro.col.maxed') }}</th>
                    <th>{{ t(current ? 'baro.col.advice' : 'baro.col.adviceNext') }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(item, index) in rows" :key="item.slug" :hidden="!allRows && index >= FIRST_ROWS" :class="{ 'bk-late': !allRows && index >= PHONE_ROWS }">
                    <td class="col-name">
                      <NuxtLink class="an-name" :to="localePath('/baro/' + item.slug)">
                        <img class="an-thumb" :src="pictureOf(item)" alt="" loading="lazy" width="44" height="44" />
                        <span>
                          {{ nameOf(item) }}<span v-if="fresh.has(item.slug)" class="an-badge">{{ t('baro.row.first') }}</span>
                          <small class="an-sub">{{ t('baro.kind.' + item.kind) }}</small>
                        </span>
                      </NuxtLink>
                    </td>
                    <td class="an-num" :data-label="t('baro.col.ducats')">{{ fmtPlat(item.ducats) }}</td>
                    <td class="an-num" :data-label="t('baro.col.credits')">{{ fmtPlat(item.credits) }}</td>
                    <td class="an-num grp-b" :data-label="t('baro.col.ducatCost')">{{ plat(item.ducatCost) }}</td>
                    <td class="an-num grp-a" :data-label="t('baro.col.players')">{{ plat(item.price?.resale) }}</td>
                    <td class="an-num" :data-label="t('baro.col.maxed')">{{ plat(item.price?.maxed) }}</td>
                    <td :data-label="t(current ? 'baro.col.advice' : 'baro.col.adviceNext')"><BaroVerdictPill :item="item" /></td>
                  </tr>
                </tbody>
              </table>
            </div>
            <v-btn v-if="!allRows && rows.length > PHONE_ROWS" class="bk-more" :class="{ 'bk-phone': rows.length <= FIRST_ROWS }" variant="outlined" @click="showAll('stock')">{{ t('baro.showAll', { n: rows.length }) }}</v-btn>
          </section>

          <section class="bk-panel">
            <h2>{{ t('baro.trade.title') }}</h2>
            <p class="bk-sub">{{ t('baro.trade.sub') }}</p>
            <template v-if="effect">
              <ul class="bk-facts ba-one">
                <li><span>{{ t('baro.trade.week') }}</span><b class="an-num down">{{ percentText(effect.afterWeek, locale) }}</b></li>
                <li><span>{{ t('baro.trade.month') }}</span><b class="an-num down">{{ percentText(effect.afterMonth, locale) }}</b></li>
              </ul>
              <p class="bk-sub bk-more">{{ t('baro.trade.measured', { n: effect.samples }) }}</p>
            </template>
            <ul class="ba-tips">
              <li>{{ t('baro.trade.tipBuy') }}</li>
              <li>{{ t('baro.trade.tipSell') }}</li>
              <li>{{ t('baro.trade.tipWait') }}</li>
            </ul>
          </section>

          <section class="bk-panel">
            <h2>{{ t('baro.plan.title') }}</h2>
            <p class="bk-sub">{{ t('baro.plan.sub') }}</p>
            <div class="ba-plan">
              <v-text-field v-model.number="wanted" type="number" min="0" step="50" density="compact" hide-details :label="t('baro.plan.label')" placeholder="1000" persistent-placeholder @change="trackAction('baro_ducat_plan', { ducats: wanted })" />
              <output class="an-num">{{ planCost ? t('baro.plan.cost', { n: fmtPlat(planCost) }) : '—' }}</output>
            </div>
            <ul class="bk-facts ba-one">
              <li v-for="part in board.market.parts" :key="part.slug">
                <a class="bk-link" :href="'https://warframe.market/items/' + part.slug" target="_blank" rel="noopener" @click="trackMarketOpen(part.name, { source: 'baro_ducats' })">{{ localName('items', part.slug, part.name) }}</a>
                <span>{{ t('baro.ducats', { n: part.ducats }) }} · {{ plat(part.price) }}</span>
              </li>
            </ul>
            <NuxtLink class="bk-link bk-more ba-block" :to="localePath('/ducats')">{{ t('baro.plan.more') }} →</NuxtLink>
          </section>

          <section class="bk-panel bk-panel--wide">
            <h2>{{ t('baro.videos.title') }}</h2>
            <p class="bk-sub">{{ t('baro.videos.sub') }}</p>
            <div class="ba-videos">
              <figure v-for="video in videos" :key="video.id">
                <YouTubeEmbed :id="video.id" :title="video.title" :channel="video.channel" max="none" />
                <figcaption class="an-sub">{{ date(video.publishedAt) }}</figcaption>
              </figure>
            </div>
          </section>

          <section class="bk-panel bk-panel--wide">
            <h2>{{ t('baro.all.title') }}</h2>
            <p class="bk-sub">{{ t('baro.all.sub') }}</p>
            <v-text-field v-model="search" density="compact" hide-details clearable prepend-inner-icon="mdi-magnify" :label="t('baro.all.search')" placeholder="Primed Continuity" persistent-placeholder class="ba-search" @focus="loadEverything" />
            <ul v-if="found.length" class="bk-facts bk-more">
              <li v-for="(item, index) in found" :key="item.slug" :hidden="!allFound && index >= FIRST_FOUND" :class="{ 'bk-late': !allFound && index >= PHONE_FOUND }">
                <NuxtLink class="bk-link" :to="localePath('/baro/' + item.slug)">{{ nameOf(item) }}</NuxtLink>
                <span>{{ item.always ? t('baro.row.always') : item.lastSold ? date(item.lastSold) : t('baro.row.never') }}</span>
              </li>
            </ul>
            <p v-else class="an-empty">{{ t('baro.all.empty') }}</p>
            <v-btn v-if="!allFound && found.length > PHONE_FOUND" class="bk-more" :class="{ 'bk-phone': found.length <= FIRST_FOUND }" variant="outlined" @click="showAll('items')">{{ t('baro.showAll', { n: found.length }) }}</v-btn>
          </section>

          <section class="bk-panel bk-panel--wide">
            <h2>{{ t('baro.faq.title') }}</h2>
            <dl class="ba-faq">
              <div v-for="entry in faq" :key="entry.q">
                <dt>{{ entry.q }}</dt>
                <dd>{{ entry.a }}</dd>
              </div>
            </dl>
          </section>
        </div>
      </template>

      <i18n-t keypath="baro.source" tag="p" class="an-note">
        <template #wiki><a class="bk-link" href="https://wiki.warframe.com/w/Baro_Ki%27Teer/Trades" target="_blank" rel="noopener">WARFRAME Wiki</a></template>
        <template #license><a class="bk-link" href="https://creativecommons.org/licenses/by-nc-sa/3.0/" target="_blank" rel="noopener license">CC BY-NC-SA</a></template>
      </i18n-t>
    </div>
  </div>
</template>

<script setup lang="ts">
import '~/assets/baro.css'
import type { BaroBoard, BaroItem, BaroKind } from '~/utils/baro-types'
import { BARO_GUIDES, BARO_PICKS } from '~/data/baro'

const FIRST_ROWS = 24
const FIRST_FOUND = 60
/** A phone shows one item per row: fewer of them before the button. */
const PHONE_ROWS = 10
const PHONE_FOUND = 16
const LIST_ROWS = 8

const { t, locale } = useI18n()
const localePath = useLocalePath()
const origin = useSiteOrigin()
const base = useApiBase()
const { localName } = useLocalizedName()
const { trackAction, trackFilter, trackMarketOpen, trackSearch, trackSort } = useAnalytics()

// A read that fails later keeps what is on the page.
let kept: BaroBoard | null = null
const { data: board, refresh } = await useAsyncData<BaroBoard | null>('baro', async () => {
  const answer = await fetchMarketData<BaroBoard | null>(`${base}/baro`, { timeout: 10_000 }).catch(() => null)
  if (answer && Array.isArray(answer.items)) kept = firstBoard(answer)
  return kept
}, { deep: false })
kept = board.value ?? null
if (import.meta.server && !board.value) {
  const event = useRequestEvent()
  if (event) setResponseStatus(event, 503)
}

const { now, moment } = useBaroClock(() => board.value, refresh)
const { nameOf, pictureOf, date, days, plat, ago } = useBaroText(now)
useBaroReady()

const current = computed(() => !!board.value?.stock.current && moment.value.here)
const stock = computed(() => (board.value ? stockOf(board.value) : []))
const hereSlugs = computed(() => (current.value ? board.value!.stock.slugs : []))
const fresh = computed(() => new Set(board.value?.stock.fresh))
const effect = computed(() => board.value?.market.effect ?? null)
const worthIt = computed(() => stock.value.filter((item) => item.verdict === 'profit' || item.verdict === 'slow').length)

const bySlug = computed(() => new Map((board.value?.items ?? []).map((item) => [item.slug, item])))
const picks = computed(() => BARO_PICKS.map((slug) => bySlug.value.get(slug)).filter((item): item is BaroItem => !!item))
const resell = computed(() => bestToResell(stock.value, LIST_ROWS))
const overdue = computed(() => mostOverdue(board.value?.items ?? [], LIST_ROWS))
const resellNote = (item: BaroItem) => t('baro.resell.note', { margin: fmtPlat(marginOf(item)!), volume: fmtPlat(item.price!.volume) })
const overdueNote = (item: BaroItem) => t('baro.overdue.note', { gap: days(item.usualGapDays!), ago: ago(item.lastSold!) })

// ── What he sells ───────────────────────────────────────────────────────────
const kind = ref<'all' | BaroKind>('all')
const sort = ref<BaroSort>('advice')
const allRows = ref(false)
const kinds = computed(() => {
  const present = new Set(stock.value.map((item) => item.kind))
  return ['all', ...(['mod', 'weapon', 'relic', 'cosmetic', 'decoration', 'other'] as const).filter((one) => present.has(one))] as const
})
const sorts = computed(() => (['advice', 'price', 'ducats', 'name'] as const).map((value) => ({ value, title: t('baro.sort.' + value) })))
const rows = computed(() => sortItems(stock.value.filter((item) => kind.value === 'all' || item.kind === kind.value), sort.value))

// ── Ducats ──────────────────────────────────────────────────────────────────
const wanted = ref<number | ''>(1000)
const planCost = computed(() => {
  const rate = board.value?.market.ducatsPerPlatinum
  return rate && Number(wanted.value) > 0 ? Math.ceil(Number(wanted.value) / rate) : 0
})

// ── Every item ──────────────────────────────────────────────────────────────
const search = ref<string | null>('')
const allFound = ref(false)
/** Skins and decorations too: only who searches needs them, so they come then. */
const everything = shallowRef<BaroItem[] | null>(null)
let loading = false
async function loadEverything() {
  if (everything.value || loading) return
  loading = true
  everything.value = await fetchMarketData<BaroBoard>(`${base}/baro`).then((answer) => answer.items ?? null).catch(() => null)
  loading = false
}
const found = computed(() => {
  const query = (search.value ?? '').trim()
  const items = query ? (everything.value ?? board.value?.items ?? []) : (board.value?.items ?? []).filter((item) => item.traded)
  return items
    .filter((item) => !query || matchesItem(item, query, nameOf(item)))
    .sort((a, b) => nameOf(a).localeCompare(nameOf(b), locale.value))
})
let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(search, (query) => {
  clearTimeout(searchTimer)
  if (!query?.trim()) return
  loadEverything()
  searchTimer = setTimeout(() => trackSearch(query.trim(), found.value.length), 700)
})
onBeforeUnmount(() => clearTimeout(searchTimer))

function showAll(list: 'stock' | 'items') {
  if (list === 'stock') allRows.value = true
  else allFound.value = true
  trackAction('baro_show_all', { list })
}

// ── Videos, answers and what search engines read ────────────────────────────
const videos = computed(() => {
  const visit = pickVideos(board.value?.videos ?? [], locale.value, 3)
  const guides = pickVideos(BARO_GUIDES, locale.value, 6 - visit.length)
  return [...visit, ...guides]
})

const answer = computed(() => {
  const { here, startsAt, endsAt, relay, planet } = moment.value
  if (!startsAt || !endsAt) return t('baro.answer.unknown')
  const dates = { start: date(startsAt, 'time'), end: date(endsAt, 'time') }
  if (!relay) return t('baro.answer.about', dates)
  if (!here) return t('baro.answer.next', { ...dates, relay, planet })
  return t(current.value ? 'baro.answer.here' : 'baro.answer.landing', { ...dates, relay, planet, count: stock.value.length })
})

const faq = computed(() => {
  const rate = board.value?.market.ducatsPerPlatinum
  return [
    { q: t('baro.faq.when.q'), a: answer.value },
    { q: t('baro.faq.often.q'), a: t('baro.faq.often.a') },
    { q: t('baro.faq.buy.q'), a: t('baro.faq.buy.a', { items: picks.value.slice(0, 4).map(nameOf).join(', ') }) },
    { q: t('baro.faq.ducats.q'), a: t('baro.faq.ducats.a') + (rate ? ' ' + t('baro.faq.ducats.rate', { rate }) : '') },
    { q: t('baro.faq.sell.q'), a: t('baro.faq.sell.a') },
    { q: t('baro.faq.prices.q'), a: t('baro.faq.prices.a') },
  ]
})

useHead(() => {
  if (!board.value) return {}
  const page = origin + localePath('/baro')
  const graph = [
    {
      '@type': 'ItemList',
      '@id': page + '#stock',
      name: t(current.value ? 'baro.stock.titleNow' : 'baro.stock.titleLast', { date: date(board.value.stock.date) }),
      numberOfItems: rows.value.length,
      itemListElement: sortItems(stock.value, 'advice').map((item, index) => ({
        '@type': 'ListItem', position: index + 1, name: nameOf(item), url: origin + localePath('/baro/' + item.slug),
      })),
    },
    {
      '@type': 'FAQPage',
      mainEntity: faq.value.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
    },
    ...videos.value.map((video) => ({
      '@type': 'VideoObject',
      name: video.title,
      description: `${video.title} (${video.channel})`,
      thumbnailUrl: `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`,
      uploadDate: video.publishedAt,
      embedUrl: `https://www.youtube.com/embed/${video.id}`,
      inLanguage: video.language,
    })),
  ]
  return {
    script: [{ type: 'application/ld+json', innerHTML: JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c') }],
  }
})
</script>

<style scoped>
.ba-lede { margin-top: 10px; }
.ba-filters { align-items: center; justify-content: space-between; }
.ba-filters .an-cats { margin: 0; }
.ba-table { padding: 10px 0 0; }
.ba-one { grid-template-columns: minmax(0, 1fr); }
.ba-block { display: block; }
.ba-tips { margin: 0; padding-left: 20px; color: var(--pearl); line-height: 1.6; }
.ba-tips li + li { margin-top: 6px; }
.ba-plan { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: center; gap: 14px; margin-bottom: 8px; }
.ba-plan output { color: var(--energy); font-size: 1.1rem; }
.ba-videos { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; }
.ba-videos figure { margin: 0; }
.ba-search { max-width: 420px; }
.ba-faq { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px 28px; margin: 10px 0 0; }
.ba-faq dt { color: var(--ink); font-weight: 700; }
.ba-faq dd { margin: 4px 0 0; color: var(--pewter); line-height: 1.55; }
@media (width < 960px) {
  .ba-videos { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (width < 640px) {
  .ba-videos, .ba-faq { grid-template-columns: minmax(0, 1fr); }
  .ba-search { max-width: none; }
}
</style>

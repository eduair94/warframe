<!-- /baro/<item>: what one item of Baro is worth, every visit that brought it, and when to expect it again. -->
<template>
  <div class="an">
    <div class="an-console">
      <div v-if="!page || !item" class="an-empty">
        <h1 class="an-title">{{ prettifySlug(slug) }}</h1>
        <p role="alert">{{ t(missing ? 'baro.item.notFound' : 'baro.failed') }}</p>
        <NuxtLink class="bk-link" :to="localePath('/baro')">{{ t('baro.item.back') }} →</NuxtLink>
      </div>

      <template v-else>
        <header class="an-hero">
          <div class="an-hero__text">
            <NuxtLink class="an-eyebrow bi-back" :to="localePath('/baro')">Baro Ki'Teer</NuxtLink>
            <div class="bi-title">
              <img class="an-thumb" :src="pictureOf(item)" alt="" width="72" height="72" />
              <h1 class="an-title">{{ name }}</h1>
            </div>
            <p class="an-lede">{{ answer }}</p>
            <div class="bi-actions">
              <v-btn v-if="item.traded" size="small" variant="tonal" prepend-icon="mdi-open-in-new" :href="'https://warframe.market/items/' + item.slug" target="_blank" rel="noopener" @click="trackMarketOpen(item.name, { source: 'baro_item' })">{{ t('baro.item.market') }}</v-btn>
              <MarketWatchButton v-if="item.traded" :url-name="item.slug" :item-name="item.name" source="baro" />
            </div>
          </div>
          <BaroVisitCard :moment="moment" :now="now" />
        </header>

        <div class="an-stats">
          <div class="an-stat"><div class="an-stat__num is-gold">{{ fmtPlat(item.ducats) }}</div><div class="an-stat__lbl">{{ t('baro.col.ducats') }}</div></div>
          <div class="an-stat"><div class="an-stat__num">{{ fmtPlat(item.credits) }}</div><div class="an-stat__lbl">{{ t('baro.col.credits') }}</div></div>
          <div class="an-stat"><div class="an-stat__num is-good">{{ plat(item.price?.resale) }}</div><div class="an-stat__lbl">{{ t('baro.col.players') }}</div></div>
          <div class="an-stat"><div class="an-stat__num is-alt">{{ item.always ? '—' : item.timesSold }}</div><div class="an-stat__lbl">{{ t('baro.item.visits') }}</div></div>
        </div>

        <div class="bk-grid">
          <section class="bk-panel">
            <h2>{{ t('baro.item.adviceTitle') }}</h2>
            <p class="bk-sub">{{ t('baro.verdictWhy.' + item.verdict) }}</p>
            <BaroVerdictPill :item="item" />
            <ul class="bk-facts bi-one bk-more">
              <li v-if="item.ducatCost"><span>{{ t('baro.item.ducatCost') }}</span><b class="an-num">{{ plat(item.ducatCost) }}</b></li>
              <li v-if="item.price?.ask"><span>{{ t('baro.item.ask') }}</span><b class="an-num">{{ plat(item.price.ask) }}</b></li>
              <li v-if="item.price?.basis === 'sales'"><span>{{ t('baro.item.sales', { n: fmtPlat(item.price.volume) }) }}</span><b class="an-num">{{ plat(item.price.resale) }}</b></li>
              <li v-if="item.price?.maxed"><span>{{ t('baro.item.maxed') }}</span><b class="an-num">{{ plat(item.price.maxed) }}</b></li>
              <li v-if="item.usualGapDays"><span>{{ t('baro.item.gap') }}</span><b class="an-num">{{ days(item.usualGapDays) }}</b></li>
            </ul>
          </section>

          <section class="bk-panel">
            <h2>{{ t('baro.item.chartTitle') }}</h2>
            <template v-if="page.points.length > 1">
              <p class="bk-sub">{{ t(item.kind === 'mod' ? 'baro.item.chartSubMod' : 'baro.item.chartSub') }}</p>
              <PriceHistoryChart :points="chart" :marks="page.soldOn" :width="560" />
              <p v-if="effect" class="bk-sub bk-more">{{ t('baro.item.effect', { week: percentText(effect.afterWeek, locale), month: percentText(effect.afterMonth, locale) }) }}</p>
            </template>
            <p v-else class="bk-sub">{{ t(item.traded ? 'baro.verdictWhy.unpriced' : 'baro.item.noChart') }}</p>
          </section>

          <section class="bk-panel bk-panel--wide">
            <h2>{{ t('baro.item.historyTitle', { name }) }}</h2>
            <p class="bk-sub">{{ pace }}</p>
            <ul v-if="page.soldOn.length" class="bi-dates">
              <li v-for="day in page.soldOn" :key="day"><time :datetime="day">{{ date(day) }}</time></li>
            </ul>
          </section>

          <section v-if="page.related.length" class="bk-panel bk-panel--wide">
            <h2>{{ t('baro.item.relatedTitle') }}</h2>
            <ul class="bk-facts bk-more">
              <li v-for="other in page.related" :key="other.slug">
                <NuxtLink class="bk-link" :to="localePath('/baro/' + other.slug)">{{ nameOf(other) }}</NuxtLink>
                <span>{{ other.lastSold ? date(other.lastSold) : '—' }}</span>
              </li>
            </ul>
            <NuxtLink class="bk-link bk-more bi-block" :to="localePath('/baro')">{{ t('baro.item.back') }} →</NuxtLink>
          </section>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup lang="ts">
import '~/assets/baro.css'
import type { BaroItemPage } from '~/utils/baro-types'

const { t, locale } = useI18n()
const route = useRoute()
const localePath = useLocalePath()
const base = useApiBase()
const { trackMarketOpen } = useAnalytics()

const slug = computed(() => String(route.params.item))

// A read that fails later keeps what is on the page.
let kept: BaroItemPage | null = null
const { data: page, error, refresh } = await useAsyncData<BaroItemPage | null>(
  () => `baro-${slug.value}`,
  async () => {
    const answer = await fetchMarketData<BaroItemPage | null>(`${base}/baro/${encodeURIComponent(slug.value)}`, { timeout: 10_000 }).catch(() => undefined)
    const statusCode = entityPayloadStatus('baro', answer)
    if (statusCode === 503 && kept?.item.slug === slug.value) return kept
    if (statusCode !== 200) throw createError({ statusCode, statusMessage: statusCode === 404 ? 'Baro has not sold this item' : 'Baro data temporarily unavailable' })
    kept = answer as BaroItemPage
    return kept
  },
  { deep: false, watch: [slug] },
)
kept = page.value ?? null
const missing = computed(() => error.value?.statusCode === 404)
if (import.meta.server && !page.value) {
  const event = useRequestEvent()
  if (event) setResponseStatus(event, missing.value ? 404 : 503)
}

const { now, moment } = useBaroClock(() => page.value, refresh)
const { nameOf, pictureOf, date, days, plat, ago } = useBaroText(now)
useBaroReady()

const item = computed(() => page.value?.item ?? null)
const name = computed(() => (item.value ? nameOf(item.value) : prettifySlug(slug.value)))
const effect = computed(() => page.value?.market.effect ?? null)
const chart = computed(() => (page.value?.points ?? []).map((point) => ({ ...point, volume: 0 })))
const inStock = computed(() => !!page.value?.inStock && moment.value.here)

const pace = computed(() => {
  if (!item.value) return ''
  const { always, retired, seasonal, usualGapDays, timesSold } = item.value
  if (always) return t('baro.item.always')
  if (!timesSold) return t('baro.item.never')
  if (retired) return t('baro.item.retired')
  if (seasonal) return t('baro.item.seasonal')
  return usualGapDays ? t('baro.item.pace', { gap: days(usualGapDays) }) : t('baro.item.paceUnknown')
})
const answer = computed(() => {
  if (!item.value) return ''
  if (inStock.value) return t('baro.item.here', { name: name.value, end: date(moment.value.endsAt!, 'time') })
  const { lastSold } = item.value
  return lastSold ? `${t('baro.item.last', { name: name.value, date: date(lastSold), ago: ago(lastSold) })} ${pace.value}` : pace.value
})

useSeoPage({
  title: () => t('baro.item.seoTitle', { name: name.value }),
  description: () => {
    if (!item.value) return t('baro.item.notFound')
    const { ducats, credits, price } = item.value
    const cost = t('baro.item.seoCost', { name: name.value, ducats: fmtPlat(ducats), credits: fmtPlat(credits) })
    return [cost, price && t('baro.item.seoPrice', { price: fmtPlat(price.resale) }), answer.value].filter(Boolean).join(' ')
  },
})
// A skin has a price in ducats and some dates: useful to who looks for it here, too little for a search result.
useHead(() => (item.value && !item.value.traded ? { meta: [{ name: 'robots', content: 'noindex, follow' }] } : {}))
useMarketItemLd({
  name,
  description: answer,
  image: () => (item.value?.image ? pictureOf(item.value) : undefined),
  plat: () => item.value?.price?.resale,
})
</script>

<style scoped>
.bi-back { text-decoration: none; }
.bi-back:hover { color: var(--gold-ink); }
.bi-title { display: flex; align-items: center; gap: 16px; margin-bottom: 12px; }
.bi-title .an-title { margin: 0; overflow-wrap: anywhere; }
.bi-title .an-thumb { width: 72px; height: 72px; }
.bi-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-top: 16px; }
.bi-actions .v-btn { text-transform: none; }
.bi-one { grid-template-columns: minmax(0, 1fr); }
.bi-block { display: block; }
.bi-dates { display: flex; flex-wrap: wrap; gap: 8px; margin: 0; padding: 0; list-style: none; }
.bi-dates li { padding: 4px 10px; border: 1px solid var(--line); color: var(--pearl); font: 600 0.9rem/1.4 var(--font-hud); }
.bi-dates li:first-child { border-color: rgba(var(--energy-rgb), 0.5); color: var(--energy); }
@media (width < 700px) {
  .bi-actions .v-btn { min-height: 44px; }
}
</style>

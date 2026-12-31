<template>
  <aside
    v-if="freshness.status !== 'empty' && freshness.status !== 'fresh'"
    class="market-freshness"
    role="status"
    aria-atomic="true"
    aria-labelledby="market-freshness-title"
  >
    <strong id="market-freshness-title" class="market-freshness__title">{{ t(freshness.status === 'mixed' ? 'marketFreshness.partialTitle' : 'marketFreshness.title') }}</strong>
    <p v-if="freshness.status === 'stale'">{{ t('marketFreshness.body') }}</p>
    <p v-else-if="freshness.status === 'mixed'">{{ t('marketFreshness.coverageTiered', freshness.counts) }}</p>
    <i18n-t v-if="freshness.latestUpdate" keypath="marketFreshness.latest" tag="p" class="market-freshness__date">
      <template #time>
        <time :datetime="freshness.latestUpdate">{{ marketTimestampUtc(freshness.latestUpdate) }}</time>
      </template>
    </i18n-t>
    <p v-else class="market-freshness__date">{{ t('marketFreshness.unknown') }}</p>
  </aside>
</template>

<script setup lang="ts">
import { catalogueFreshness, freshnessAt, marketTimestampUtc } from '~/utils/market-freshness'

const items = useItemsStore()
const { t } = useI18n()
// Moved by useMarketClock, in app.vue.
const clock = useState<number>('market-freshness-clock', () => Date.now())
// The first rows cannot speak for the whole catalogue: the server read it and says it for them.
const freshness = computed(() => (items.opening
  ? freshnessAt(items.opening.freshness, clock.value)
  : catalogueFreshness(items.allItems, clock.value)))
</script>

<style scoped>
.market-freshness {
  margin: 0 0 1rem;
  padding: 0.85rem 1rem;
  border: 1px solid rgba(var(--gold-rgb), 0.35);
  border-radius: 6px;
  background: rgba(var(--gold-rgb), 0.06);
  color: #d2d6e0;
  line-height: 1.5;
}
.market-freshness__title { color: #e6c773; }
.market-freshness p { margin: 0.25rem 0 0; }
.market-freshness__date { font-size: 0.875rem; color: #aeb5c7; }
</style>

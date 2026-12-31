<template>
  <!-- In every row of the home: a plain element with Vuetify's classes, as the other cells (see index.vue). -->
  <button
    v-if="urlName"
    v-bind="$attrs"
    type="button"
    class="v-btn v-btn--density-default v-btn--size-small v-btn--variant-tonal market-watch"
    :class="{ 'market-watch--saved': entry }"
    :aria-label="label + ' · ' + displayName"
    :title="entry ? label : t('portfolio.addLabel')"
    @click.stop="select"
  >
    <span class="v-btn__overlay" /><span class="v-btn__underlay" />
    <span class="v-btn__prepend"><i class="mdi v-icon v-icon--size-default notranslate" :class="entry ? 'mdi-star' : 'mdi-star-outline'" aria-hidden="true" /></span>
    <span class="v-btn__content">{{ label }}</span>
  </button>
  <span v-if="failed" role="alert" class="text-error text-caption">{{ t('account.sync.error') }}</span>
</template>

<script setup lang="ts">
import { hasAlert } from '~/utils/marketWatch'

defineOptions({ inheritAttrs: false })
const props = defineProps<{
  urlName: string
  itemName: string
  source: 'home' | 'set' | 'relic' | 'baro'
}>()
const { t } = useI18n()
const localePath = useLocalePath()
const { localName } = useLocalizedName()
const { watchlist, watchItem } = useUserData()
const { trackAction, trackWatchlist } = useAnalytics()
const failed = ref(false)
const displayName = computed(() => localName('items', props.urlName, props.itemName))
const entry = computed(() => watchlist.value[props.urlName])
const label = computed(() => {
  if (!entry.value) return t('account.stats.watchlist')
  return t(hasAlert(entry.value) ? 'portfolio.card.edit' : 'portfolio.card.setUp')
})

function select() {
  const { urlName, itemName, source } = props
  if (entry.value) {
    trackAction('watchlist_alert_open', { source, item_name: itemName })
    return navigateTo(localePath({ path: '/portfolio', query: { alert: urlName } }))
  }
  const result = watchItem({ url_name: urlName, item_name: itemName })
  failed.value = result === 'failed'
  if (result === 'added') trackWatchlist('add', itemName, { source })
}
</script>

<style scoped>
.market-watch.v-btn {
  height: auto;
  min-height: 34px;
  max-width: 100%;
  padding: 6px 12px;
  color: var(--gold-ink);
  font: 700 0.9rem/1.15 'Rajdhani', sans-serif;
  letter-spacing: 0.02em;
  text-transform: none;
}
.market-watch.v-btn :deep(.v-btn__content) { white-space: normal; }
.market-watch--saved.v-btn { color: var(--energy); }
@media (max-width: 700px) {
  .market-watch.v-btn { min-height: 44px; }
}
</style>

<template>
  <v-btn
    v-if="urlName"
    v-bind="$attrs"
    class="market-watch"
    :class="{ 'market-watch--saved': entry }"
    size="small"
    variant="tonal"
    :aria-label="label + ' · ' + displayName"
    :title="entry ? label : t('portfolio.addLabel')"
    :prepend-icon="entry ? 'mdi-star' : 'mdi-star-outline'"
    @click.stop="select"
  >
    {{ label }}
  </v-btn>
  <span v-if="failed" role="alert" class="text-error text-caption">{{ t('account.sync.error') }}</span>
</template>

<script setup lang="ts">
import { hasAlert } from '~/utils/marketWatch'

defineOptions({ inheritAttrs: false })
const props = defineProps<{
  urlName: string
  itemName: string
  source: 'home' | 'set' | 'relic'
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
  color: #e7cf95;
  font: 700 0.9rem/1.15 'Rajdhani', sans-serif;
  letter-spacing: 0.02em;
  text-transform: none;
}
.market-watch.v-btn :deep(.v-btn__content) { white-space: normal; }
.market-watch--saved.v-btn { color: #35d6d0; }
.market-watch:focus-visible { outline: 2px solid #35d6d0; outline-offset: 2px; }
@media (max-width: 700px) {
  .market-watch.v-btn { min-height: 44px; }
}
</style>

<template>
  <span class="pill" :class="LOOK[item.verdict]">
    {{ t('baro.verdict.' + item.verdict) }}
    <b v-if="figure">{{ figure }}</b>
  </span>
</template>

<script setup lang="ts">
import type { BaroItem, BaroVerdict } from '~/utils/baro-types'

const props = defineProps<{ item: BaroItem }>()
const { t } = useI18n()

const LOOK: Record<BaroVerdict, string> = {
  profit: 'pill--good',
  slow: 'pill--alt',
  market: 'pill--alt',
  even: 'pill--even',
  unpriced: 'pill--even',
  collect: 'pill--even',
}

const figure = computed(() => {
  const { item } = props
  if (item.verdict === 'market') return t('baro.figure.players', { n: fmtPlat(playerPrice(item)!) })
  const margin = marginOf(item)
  if (margin === null) return ''
  return t('baro.figure.margin', { n: (margin > 0 ? '+' : margin < 0 ? '−' : '') + fmtPlat(Math.abs(margin)) })
})
</script>

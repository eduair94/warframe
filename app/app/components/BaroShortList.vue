<!-- A few items of Baro in rows: picture, name with one line about it, and what it costs in ducats and between players. -->
<template>
  <ul class="bsl">
    <li v-for="item in items" :key="item.slug" class="bsl__row">
      <img class="an-thumb" :src="pictureOf(item)" alt="" loading="lazy" width="44" height="44" />
      <div class="bsl__text">
        <NuxtLink class="bk-link" :to="localePath('/baro/' + item.slug)">{{ nameOf(item) }}</NuxtLink>
        <span v-if="hereSlugs?.includes(item.slug)" class="an-badge">{{ t('baro.row.hereNow') }}</span>
        <small class="an-sub">{{ note(item) }}</small>
      </div>
      <div class="bsl__cost an-num">
        {{ t('baro.ducats', { n: fmtPlat(item.ducats) }) }}
        <small class="an-sub">{{ item.price ? t('baro.figure.players', { n: fmtPlat(playerPrice(item)!) }) : '—' }}</small>
      </div>
    </li>
  </ul>
</template>

<script setup lang="ts">
import type { BaroItem } from '~/utils/baro-types'

const props = defineProps<{
  items: BaroItem[]
  note: (item: BaroItem) => string
  /** The ones he is selling at this moment. */
  hereSlugs?: string[]
  now: number
}>()
const { t } = useI18n()
const localePath = useLocalePath()
const { nameOf, pictureOf } = useBaroText(toRef(props, 'now'))
</script>

<style scoped>
.bsl { margin: 0; padding: 0; list-style: none; }
.bsl__row {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  min-height: 60px;
  padding: 7px 0;
  border-top: 1px solid var(--line);
}
.bsl__text { font-weight: 600; }
.bsl__text .an-sub { font-size: 0.85rem; line-height: 1.35; }
.bsl__cost { text-align: right; white-space: nowrap; }
</style>

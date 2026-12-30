<template>
  <!-- The same worlds as the map, as buttons: on a phone a small moon is hard to hit. -->
  <div class="scw">
    <p class="scw__hint">{{ t('starChart.panel.idle') }}</p>
    <ul class="scw__list">
      <li v-for="w in worlds" :key="w.planet">
        <button
          type="button"
          class="scw__btn"
          :class="{ 'is-on': w.planet === selected }"
          :aria-pressed="w.planet === selected ? 'true' : 'false'"
          @click="emit('select', w.planet)"
        >
          <img v-if="worldPicture(w.planet)" class="scw__pic" :src="worldPicture(w.planet)!" alt="" width="40" height="40" loading="lazy" decoding="async" />
          <span class="scw__text">
            <span class="scw__name">{{ w.planet }}</span>
            <span class="scw__val">{{ format(w.value) }}<small>p</small></span>
          </span>
        </button>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { worldPicture } from '~/utils/starSystems'

defineProps<{
  worlds: { planet: string; value: number }[]
  selected: string
  format: (n: number) => string
}>()
const emit = defineEmits<{ select: [planet: string] }>()
const { t } = useI18n()
</script>

<style scoped>
.scw { padding: 14px; }
.scw__hint { margin: 0 0 10px; color: var(--ink-soft, #b6bcd0); font-family: 'Rajdhani', sans-serif; font-size: 1rem; }
.scw__list { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.scw__btn {
  display: flex; align-items: center; gap: 10px;
  width: 100%; height: 100%; min-height: 44px; padding: 6px 12px;
  border: 1px solid rgba(200, 168, 92, 0.2);
  background: rgba(16, 18, 34, 0.7);
  color: #dfe3f0; text-align: start; cursor: pointer;
  font-family: 'Rajdhani', sans-serif; font-size: 0.95rem; font-weight: 600; line-height: 1.15;
}
.scw__btn:hover { border-color: rgba(200, 168, 92, 0.55); }
.scw__btn.is-on { border-color: var(--energy); background: rgba(53, 214, 208, 0.1); }
.scw__pic { flex: none; width: 40px; height: 40px; object-fit: contain; }
.scw__text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.scw__name { overflow-wrap: break-word; }
.scw__val { color: var(--orokin-hi, #e7cf95); font-variant-numeric: tabular-nums; }
.scw__val small { margin-inline-start: 1px; font-size: 0.75rem; }
</style>

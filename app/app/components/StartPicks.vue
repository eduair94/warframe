<template>
  <!-- What to open on a page that works on one item and has none yet. A pick with an address is a link. -->
  <ul v-if="waiting" class="sp" aria-hidden="true">
    <li v-for="n in START_PICKS" :key="n"><span class="sp__pick" /></li>
  </ul>
  <ul v-else class="sp" :aria-label="label">
    <li v-for="p in picks" :key="p.id">
      <component
        :is="p.to ? NuxtLink : 'button'"
        v-bind="p.to ? { to: p.to } : { type: 'button' }"
        class="sp__pick"
        @click="emit('pick', p.id)"
      >
        <img class="sp__thumb" :src="p.thumb" alt="" width="36" height="36" loading="lazy" @error="onImgError" />
        <span class="sp__name">{{ p.name }}</span>
        <span v-if="p.note" class="sp__note">{{ p.note }}</span>
      </component>
    </li>
  </ul>
</template>

<script setup lang="ts">
import { NuxtLink } from '#components'
import { START_PICKS, type StartPick } from '~/utils/start-picks'

defineProps<{
  picks: StartPick[]
  label: string
  /** They are on their way: keeps their place, so what follows does not move. */
  waiting?: boolean
}>()
const emit = defineEmits<{ pick: [id: string] }>()

function onImgError(e: Event) {
  const img = e.target as HTMLImageElement
  if (img.src !== THUMB_PLACEHOLDER) img.src = THUMB_PLACEHOLDER
}
</script>

<style scoped>
.sp {
  list-style: none;
  width: 100%;
  margin: 8px 0 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
}
.sp__pick {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  height: 100%;
  min-height: 56px;
  padding: 8px 12px;
  border: 1px solid var(--line);
  background: rgba(16, 18, 34, 0.7);
  color: var(--ink);
  font-family: var(--font-hud);
  font-size: 1rem;
  font-weight: 600;
  letter-spacing: 0;
  line-height: 1.2;
  text-align: start;
  text-decoration: none;
  cursor: pointer;
}
.sp__pick:hover { border-color: var(--orokin); }
.sp__thumb { flex: none; width: 36px; height: 36px; object-fit: contain; }
.sp__name { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.sp__note { flex: none; color: var(--gold-ink); font-variant-numeric: tabular-nums; }
@media (width < 1000px) { .sp { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@media (width < 760px) { .sp { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (width < 480px) {
  .sp { grid-template-columns: minmax(0, 1fr); gap: 8px; }
  .sp > :nth-child(n + 13) { display: none; }
}
</style>

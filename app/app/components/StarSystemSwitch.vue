<template>
  <!-- The swap between the two star systems, like the one in the game's navigation. -->
  <v-btn-toggle
    :model-value="modelValue"
    mandatory
    class="sss"
    role="group"
    :aria-label="t('starSystems.choose')"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <v-btn
      v-for="s in STAR_SYSTEMS"
      :key="s"
      :value="s"
      class="sss__btn"
      :aria-pressed="s === modelValue ? 'true' : 'false'"
    >
      <img class="sss__pic" :src="`/img/worlds/${s === 'tau' ? 'fornax' : 'earth'}.webp`" alt="" width="34" height="34" />
      <span class="sss__text">
        <span class="sss__name">{{ t(`starSystems.${s}`) }}</span>
        <span v-if="counts" class="sss__count">{{ t('starSystems.worlds', { n: counts[s] }) }}</span>
      </span>
    </v-btn>
  </v-btn-toggle>
</template>

<script setup lang="ts">
import { STAR_SYSTEMS, type StarSystem } from '~/utils/starSystems'

defineProps<{
  modelValue: StarSystem
  /** Worlds to look at in each system: all of them, or the ones a search or filter found. */
  counts?: Record<StarSystem, number> | null
}>()
const emit = defineEmits<{ 'update:modelValue': [system: StarSystem] }>()
const { t } = useI18n()
</script>

<style scoped>
.sss { display: flex; width: 100%; height: auto; }
.sss__btn.v-btn { flex: 1 1 0; min-width: 0; height: auto; min-height: 52px; padding: 6px 12px; }
.sss__btn :deep(.v-btn__content) { display: flex; align-items: center; gap: 10px; min-width: 0; white-space: normal; }
.sss__pic { flex: none; width: 34px; height: 34px; object-fit: contain; }
.sss__text { display: flex; flex-direction: column; align-items: flex-start; min-width: 0; line-height: 1.15; text-align: start; }
.sss__name { font-size: 0.95rem; font-weight: 700; }
.sss__count { font-size: 0.8rem; font-weight: 600; letter-spacing: 0.02em; text-transform: none; opacity: 0.85; }
</style>

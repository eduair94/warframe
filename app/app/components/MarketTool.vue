<template>
  <slot v-if="mounted && !waiting" />
  <template v-else>
    <div v-if="mounted" class="tool-wait">
      <v-progress-linear indeterminate absolute height="2" color="primary" :aria-label="t('marketFreshness.loading')" />
    </div>
    <slot name="fallback" />
  </template>
</template>

<script setup lang="ts">
/**
 * <client-only> for a tool whose prices arrive after the page: until then the reader keeps the list the server drew,
 * instead of an empty tool.
 */
defineProps<{ waiting: boolean }>()
const { t } = useI18n()
const mounted = ref(false)
onMounted(() => { mounted.value = true })
</script>

<style scoped>
/* Takes no room: the list does not move when it appears. */
.tool-wait { position: relative; height: 0; }
</style>

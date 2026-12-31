<template>
  <slot v-if="mounted && (ready || (failed && !kept))" />
  <template v-else>
    <div v-if="mounted && failed" class="an-empty">
      <p role="alert">{{ t('marketFreshness.loadError') }}</p>
      <v-btn variant="outlined" class="mt-3" :loading="retrying" @click="emit('retry')">{{ t('assistant.retry') }}</v-btn>
    </div>
    <div v-else-if="mounted" class="tool-wait">
      <v-progress-linear indeterminate absolute height="2" color="primary" :aria-label="t('marketFreshness.loading')" />
    </div>
    <slot name="fallback" />
  </template>
</template>

<script setup lang="ts">
/**
 * <client-only> for a tool whose prices arrive after the page: until then the reader keeps the list the server drew,
 * instead of an empty tool. If they do not arrive the list stays, with the reason and another try.
 */
defineProps<{
  /** The data of the tool is in the browser. */
  ready: boolean
  /** It did not come. */
  failed?: boolean
  /** The server drew something worth keeping. Without it, the tool says by itself that it has no data. */
  kept?: boolean
  retrying?: boolean
}>()
const emit = defineEmits<{ retry: [] }>()
const { t } = useI18n()
const mounted = ref(false)
onMounted(() => { mounted.value = true })
</script>

<style scoped>
/* Takes no room: the list does not move when it appears. */
.tool-wait { position: relative; height: 0; }
</style>

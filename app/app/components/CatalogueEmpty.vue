<template>
  <div class="an-empty" :class="{ 'an-empty--waiting': !complete && !items.failed }">
    <slot v-if="complete" />
    <template v-else-if="items.failed">
      <p role="alert">{{ t('marketFreshness.loadError') }}</p>
      <v-btn variant="outlined" :loading="items.requested" @click="items.requestCatalogue()">{{ t('assistant.retry') }}</v-btn>
    </template>
    <p v-else role="status">{{ t('marketFreshness.loading') }}</p>
  </div>
</template>

<script setup lang="ts">
/**
 * An empty list on a page of the price catalogue. "Nothing matches your filters" (the slot) is only true
 * once the prices are here: before that the list is empty because they did not arrive.
 */
const items = useItemsStore()
const complete = computed(() => items.allItems.length > 0 && !items.partial)
const { t } = useI18n()
</script>

<style scoped>
/* What follows the list starts off the screen, so the rows do not push it when they arrive. */
.an-empty--waiting { min-height: 80vh; }
p { margin: 0; }
p + .v-btn { margin-top: 12px; }
</style>

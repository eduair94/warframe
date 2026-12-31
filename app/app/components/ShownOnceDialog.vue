<template>
  <VoidDialog :model-value="!!value" persistent :title="title" :close-label="t('access.once.done')" :max-width="560">
    <p class="so-text">{{ t('access.once.warn') }}</p>
    <v-text-field
      :model-value="value"
      class="so-value"
      variant="outlined"
      readonly
      hide-details
      :aria-label="title"
      @focus="($event.target as HTMLInputElement).select()"
    >
      <template #append-inner><CopyButton :value="value" :label="t('access.copy')" /></template>
    </v-text-field>
    <div class="so-text"><slot /></div>
    <template #actions>
      <button type="button" class="ac-btn ac-btn--gold" @click="value = ''">{{ t('access.once.done') }}</button>
    </template>
  </VoidDialog>
</template>

<script setup lang="ts">
/** A key or secret that the server shows a single time. Only its button closes it. */
defineProps<{ title: string }>()
const value = defineModel<string>({ default: '' })
const { t } = useI18n()
</script>

<style scoped src="~/assets/account-panels.css"></style>
<style scoped>
.so-text {
  color: var(--cloud);
  font-size: 0.92rem;
  line-height: 1.55;
  margin: 0 0 14px;
}
.so-value {
  margin-bottom: 14px;
}
.so-value :deep(input) {
  font-family: ui-monospace, Consolas, monospace !important;
  font-size: 0.86rem;
}
</style>

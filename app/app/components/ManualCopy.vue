<template>
  <input ref="field" class="manual-copy" readonly :value="value" :aria-label="label" @focus="field?.setSelectionRange(0, value.length, 'backward')" @click.stop />
</template>

<script setup lang="ts">
/** The browser refused the clipboard: the message, already selected, to copy by hand. Selected backward, so its start is what shows. */
defineProps<{ value: string, label: string }>()
const field = ref<HTMLInputElement>()
onMounted(() => field.value?.focus())
</script>

<style scoped>
.manual-copy {
  width: 100%;
  min-width: 0;
  min-height: 32px;
  padding: 4px 8px;
  color: var(--ink);
  background: rgba(0, 0, 0, 0.35);
  border: 1px solid rgba(var(--orokin-rgb), 0.5);
  font-size: 0.82rem;
}
</style>

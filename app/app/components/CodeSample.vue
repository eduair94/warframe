<template>
  <div class="code-sample">
    <pre tabindex="0" role="group" :aria-label="label"><code>{{ code }}</code></pre>
    <CopyButton class="code-sample__copy" :value="code" :label="t('access.copy')" />
  </div>
</template>

<script setup lang="ts">
defineProps<{ code: string, label: string }>()
const { t } = useI18n()
</script>

<style scoped>
.code-sample {
  position: relative;
  background: var(--abyss);
  border: 1px solid rgba(255, 255, 255, 0.08);
}
.code-sample pre {
  margin: 0;
  padding: 12px 44px 12px 14px;
  overflow-x: auto;
  color: var(--mist);
  font: 0.8rem/1.6 ui-monospace, Consolas, monospace;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.code-sample__copy {
  position: absolute;
  top: 6px;
  right: 6px;
}
</style>

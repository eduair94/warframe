<template>
  <v-btn
    :icon="copied ? 'mdi-check' : 'mdi-content-copy'"
    variant="text"
    size="x-small"
    :color="copied ? 'success' : undefined"
    :aria-label="copied ? t('access.copied') : label"
    :title="copied ? t('access.copied') : label"
    @click="copy"
  />
</template>

<script setup lang="ts">
/** Copies `value`, and says so with a tick. */
const props = defineProps<{ value: string, label: string }>()
const { t } = useI18n()
const copied = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined

async function copy() {
  // Without permission or over http there is no clipboard. The text can still be selected by hand.
  copied.value = await navigator.clipboard?.writeText(props.value).then(() => true, () => false) ?? false
  clearTimeout(timer)
  timer = setTimeout(() => (copied.value = false), 2000)
}
onBeforeUnmount(() => clearTimeout(timer))
</script>

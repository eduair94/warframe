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
import { copyText } from '~/utils/copy-text'

/** Copies `value`, and says so with a tick. */
const props = defineProps<{ value: string, label: string }>()
const { t } = useI18n()
const copied = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined

async function copy() {
  // Refused: the text is beside the button and can be selected by hand.
  copied.value = await copyText(props.value)
  clearTimeout(timer)
  timer = setTimeout(() => (copied.value = false), 2000)
}
onBeforeUnmount(() => clearTimeout(timer))
</script>

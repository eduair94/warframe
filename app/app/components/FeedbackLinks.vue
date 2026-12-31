<template>
  <div class="fl" role="group" :aria-label="t('feedback.ask')">
    <span class="fl__ask">{{ t('feedback.ask') }}</span>
    <div class="fl__buttons">
      <v-btn
        v-for="one in FEEDBACK_KINDS"
        :key="one"
        variant="outlined"
        color="var(--gold-ink)"
        class="fl__button"
        :prepend-icon="one === 'bug' ? 'mdi-bug-outline' : 'mdi-lightbulb-on-outline'"
        @click="openFeedback(one, source)"
      >
        {{ t(`feedback.${one}`) }}
      </v-btn>
    </div>
  </div>
</template>

<script setup lang="ts">
import { FEEDBACK_KINDS } from '~/utils/siteFeedback'

defineProps<{ source: string }>()
const { t } = useI18n()
const { openFeedback } = useFeedback()
</script>

<style scoped>
.fl__ask {
  display: block;
  margin-bottom: 12px;
}
/* Two equal buttons, one above the other where their words do not fit. */
.fl__buttons {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 184px), 1fr));
  gap: 8px;
}
.fl__button {
  height: auto !important;
  min-height: 44px;
  padding: 8px 12px;
  letter-spacing: 0.02em;
}
.fl__button :deep(.v-btn__content) {
  white-space: normal;
  text-align: start;
}
</style>

<template>
  <div class="fl" role="group" :aria-label="t('feedback.ask')">
    <span class="fl__ask">{{ t('feedback.ask') }}</span>
    <button v-for="one in FEEDBACK_KINDS" :key="one" type="button" class="fl__link" @click="openFeedback(one, source)">
      <v-icon size="16" aria-hidden="true">{{ one === 'bug' ? 'mdi-bug-outline' : 'mdi-lightbulb-on-outline' }}</v-icon>
      {{ t(`feedback.${one}`) }}
    </button>
  </div>
</template>

<script setup lang="ts">
import { FEEDBACK_KINDS } from '~/utils/siteFeedback'

defineProps<{ source: string }>()
const { t } = useI18n()
const { openFeedback } = useFeedback()
</script>

<style scoped>
.fl {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 16px;
}
.fl__link {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 32px;
  border: 0;
  background: none;
  color: var(--gold-ink);
  text-align: left;
}
.fl__link:hover {
  text-decoration: underline;
}
</style>

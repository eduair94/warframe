<template>
  <section ref="card" class="signin" :aria-label="t('assistant.signin.title')">
    <p class="signin__title" role="status">
      {{ t(freeLeft ? 'assistant.signin.titleToday' : 'assistant.signin.title', { max: FREE_QUESTIONS }) }}
    </p>
    <p class="signin__note">{{ t('assistant.signin.gives') }}</p>
    <div class="signin__actions">
      <v-btn ref="button" color="primary" variant="flat" size="small" data-testid="assistant-signin" @click="emit('open')">
        {{ t('assistant.signin.button') }}
      </v-btn>
      <span class="signin__note">{{ t('assistant.signin.after') }}</span>
    </div>
  </section>
</template>

<script setup lang="ts">
import { FREE_QUESTIONS } from '~/utils/assistant/trial'

/**
 * The next question needs an account: the free ones ran out, or the site has no more lookups today for this
 * connection. It sits with the messages, like the card that connects an AI.
 */
const emit = defineEmits<{ open: [] }>()
const { t } = useI18n()
const { freeLeft } = useAssistant()
const card = useTemplateRef<HTMLElement>('card')
const button = useTemplateRef<{ $el: HTMLElement }>('button')

// Whoever pressed Enter sees what is missing and goes on with another Enter.
onMounted(async () => {
  await nextTick()
  button.value?.$el.focus({ preventScroll: true })
  card.value?.scrollIntoView({ block: 'nearest' })
})
</script>

<style scoped>
.signin {
  display: grid;
  gap: 4px;
  padding: 12px;
  border: 1px solid var(--orokin-line);
  border-radius: 6px;
  background: var(--voidglass);
}

.signin__title {
  margin: 0;
  color: var(--gold-ink);
  font-size: 1rem;
  font-weight: 700;
}

.signin__note {
  margin: 0;
  color: var(--ink-dim);
  font-size: 0.95rem;
  line-height: 1.45;
  text-wrap: pretty;
}

.signin__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  margin-top: 6px;
}

@media (pointer: coarse) {
  .signin__actions .v-btn { min-height: 40px; }
}
</style>

<template>
  <section ref="card" class="connect" :aria-label="t('assistant.connect.title')">
    <p class="connect__title" role="status">
      {{ t(waiting ? 'assistant.connect.waiting' : 'assistant.connect.title') }}
    </p>
    <template v-if="!own">
      <p class="connect__note">{{ t('assistant.connect.puterNote') }}</p>
      <div class="connect__actions">
        <v-btn
          ref="button"
          color="primary"
          variant="flat"
          size="small"
          :loading="engine.connecting === 'puter'"
          :disabled="engine.connecting === 'key'"
          data-testid="assistant-puter"
          @click="connectPuter"
        >
          {{ t('assistant.connect.puter') }}
        </v-btn>
        <v-btn variant="text" size="small" @click="own = true">{{ t('assistant.connect.own') }}</v-btn>
      </div>
    </template>

    <form v-else class="connect__form" @submit.prevent="submit">
      <v-select
        v-model="by"
        :items="choices"
        :label="t('assistant.connect.provider')"
        density="compact"
        variant="outlined"
        hide-details
      />
      <v-text-field
        v-model="key"
        :label="t('assistant.connect.key', { name: provider.name })"
        type="password"
        name="assistant-key"
        autocomplete="off"
        spellcheck="false"
        density="compact"
        variant="outlined"
        hide-details
        autofocus
      />
      <div class="connect__wide">
        <p class="connect__note">
          {{ t('assistant.connect.keyNote', { name: provider.name }) }}
          <a :href="provider.keys" target="_blank" rel="noopener">{{ t('assistant.connect.getKey') }}</a>
        </p>
        <v-checkbox v-model="keep" :label="t('assistant.connect.keep')" density="compact" hide-details />
      </div>
      <div class="connect__actions connect__wide">
        <v-btn
          type="submit"
          color="primary"
          variant="flat"
          size="small"
          :disabled="!key.trim()"
          :loading="engine.connecting === 'key'"
        >
          {{ t('assistant.connect.submit') }}
        </v-btn>
        <v-btn variant="text" size="small" @click="own = false">{{ t('assistant.back') }}</v-btn>
      </div>
    </form>
  </section>
</template>

<script setup lang="ts">
import { PROVIDER_IDS, type ProviderId, PROVIDERS } from '~/utils/assistant/providers'

/**
 * What answers. Two ways, and the site pays for neither: the visitor's Puter account, with one button, or
 * their own key of a provider. The key stays in the browser.
 */
const props = defineProps<{ /** A question waits for the connection. */ waiting: boolean }>()

const { t } = useI18n()
const { engine, connectPuter, connectKey } = useAssistant()

const own = ref(false)
const by = ref<ProviderId>('gemini')
const key = ref('')
const keep = ref(true)
const card = useTemplateRef<HTMLElement>('card')
const button = useTemplateRef<{ $el: HTMLElement }>('button')
const provider = computed(() => PROVIDERS[by.value])
const choices = computed(() => PROVIDER_IDS.map(id => ({
  value: id,
  title: PROVIDERS[id].name,
  props: { subtitle: t(PROVIDERS[id].free ? 'assistant.connect.free' : 'assistant.connect.paid') },
})))

// Whoever already asked sees what is missing and goes on with an Enter. The card may be out of view.
watch(() => props.waiting, async (on) => {
  if (!on) return
  await nextTick()
  button.value?.$el.focus({ preventScroll: true })
  card.value?.scrollIntoView({ block: 'nearest' })
})

function submit() {
  if (key.value.trim() && !engine.connecting) void connectKey(by.value, key.value.trim(), keep.value)
}
</script>

<style scoped>
.connect {
  display: grid;
  gap: 4px;
  padding: 12px;
  border-radius: 6px;
  background: var(--voidglass);
}

.connect__title {
  margin: 0;
  color: var(--ink);
  font-size: 1rem;
  font-weight: 700;
}

.connect__note {
  margin: 0;
  color: var(--ink-dim);
  font-size: 0.95rem;
  line-height: 1.45;
  text-wrap: pretty;
}

.connect__note a { color: var(--gold-ink); }

.connect__form {
  display: grid;
  gap: 12px;
  margin-top: 8px;
}

.connect__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 4px;
}

/* The checkbox already brings its own air. */
.connect__form .connect__actions { margin-top: -8px; }

/* A small button is missed with a finger. */
@media (pointer: coarse) {
  .connect__actions .v-btn { min-height: 40px; }
}

@container (width >= 560px) {
  .connect__form { grid-template-columns: minmax(0, 2fr) minmax(0, 3fr); }
  .connect__wide { grid-column: 1 / -1; }
}
</style>

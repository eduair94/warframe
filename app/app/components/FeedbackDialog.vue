<template>
  <VoidDialog
    v-model="open"
    :title="t(`feedback.${kind}`)"
    :close-label="t('feedback.close')"
    :max-width="520"
    :form="!ticketId"
    @submit="send"
  >
    <div v-if="ticketId" ref="thanks" class="fb-thanks" tabindex="-1">
      <v-icon size="34" color="var(--energy)">mdi-check-circle-outline</v-icon>
      <p class="fb-thanks__title">{{ t('feedback.thanks') }}</p>
      <p>{{ t('feedback.ticket', { id: ticketId }) }}</p>
      <p v-if="email">{{ t('feedback.answer', { email }) }}</p>
    </div>

    <template v-else>
      <v-radio-group v-model="kind" inline hide-details class="fb-kind" :label="t('feedback.kindLabel')">
        <v-radio v-for="one in FEEDBACK_KINDS" :key="one" :value="one" :label="t(`feedback.kinds.${one}`)" color="var(--gold-ink)" />
      </v-radio-group>
      <v-textarea
        v-model="message"
        variant="outlined"
        rows="5"
        auto-grow
        max-rows="12"
        counter
        autofocus
        persistent-placeholder
        :maxlength="MESSAGE_MAX"
        :label="t(`feedback.message.${kind}`)"
        :placeholder="t(`feedback.example.${kind}`)"
      />
      <v-text-field
        v-model="email"
        variant="outlined"
        type="email"
        autocomplete="email"
        persistent-hint
        persistent-placeholder
        :label="t('feedback.email')"
        placeholder="tenno@example.com"
        :hint="t('feedback.emailHint')"
      />
      <v-checkbox
        v-if="kind === 'bug'"
        v-model="withTech"
        class="fb-tech"
        color="var(--gold-ink)"
        persistent-hint
        :label="t('feedback.tech')"
        :hint="t('feedback.techHint', { path })"
      />
      <!-- Programs fill every field. People never see this one. -->
      <div class="fb-trap" aria-hidden="true">
        <input v-model="website" name="website" tabindex="-1" autocomplete="off" />
      </div>
      <p class="fb-error" role="alert">{{ error && t(`feedback.errors.${error}`) }}</p>
    </template>

    <template #actions>
      <button v-if="ticketId" type="button" class="ac-btn ac-btn--gold" @click="open = false">{{ t('feedback.done') }}</button>
      <button v-else type="submit" class="ac-btn ac-btn--gold" :disabled="sending">
        <v-progress-circular v-if="sending" indeterminate size="16" width="2" />
        <span>{{ t('feedback.send') }}</span>
      </button>
    </template>
  </VoidDialog>
</template>

<script setup lang="ts">
import { FEEDBACK_KINDS, MESSAGE_MAX, cleanPath, readFeedback } from '~/utils/siteFeedback'

/** Suggestions and bug reports, open to visitors. The rules of the form are in utils/siteFeedback.ts, shared with the API. */
const { t, te, locale } = useI18n()
const { open, kind } = useFeedback()
const { trackAction } = useAnalytics()
const auth = useAuthStore()
const apiBase = useApiBase()

const message = ref('')
const email = ref('')
const website = ref('')
const withTech = ref(true)
const sending = ref(false)
const error = ref('')
const ticketId = ref('')
const path = ref('/')
const thanks = useTemplateRef<HTMLElement>('thanks')
let openedAt = 0

watch(open, (isOpen) => {
  if (!isOpen) return
  // The error page has no account menu, which is what restores a session elsewhere.
  void auth.init()
  // What was typed before stays, unless it was already sent.
  if (ticketId.value) message.value = ticketId.value = ''
  error.value = ''
  path.value = cleanPath(location.pathname)
  // The time to fill it runs from the first word: a draft that is sent right after reopening is not a program's.
  if (!openedAt || !message.value) openedAt = Date.now()
}, { immediate: true })

// The address of the account, also when the session is restored after the form opened. What was typed stays.
watch(() => auth.profile?.email ?? '', (address, previous = '') => {
  if (email.value === previous) email.value = address
}, { immediate: true })

async function send() {
  if (sending.value) return
  const form = {
    kind: kind.value,
    message: message.value,
    email: email.value,
    path: path.value,
    locale: locale.value,
    website: website.value,
    tech: kind.value === 'bug' && withTech.value
      ? { viewport: `${innerWidth}x${innerHeight}`, screen: `${screen.width}x${screen.height}`, language: navigator.language }
      : null,
  }
  const read = readFeedback(form)
  if ('error' in read) {
    error.value = read.error
    return
  }
  sending.value = true
  error.value = ''
  try {
    const token = auth.signedIn ? await auth.getIdToken() : null
    const answer = await $fetch<{ ticketId: string }>(`${apiBase}/feedback`, {
      method: 'POST',
      body: { ...form, fillMs: Date.now() - openedAt },
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      timeout: 20000,
      // A second try could store the message twice.
      retry: 0,
    })
    ticketId.value = answer.ticketId
    trackAction('feedback_sent', { kind: kind.value })
    await nextTick()
    thanks.value?.focus()
  } catch (e: any) {
    const code = e?.data?.error?.code
    error.value = te(`feedback.errors.${code}`) ? code : 'failed'
  } finally {
    sending.value = false
  }
}
</script>

<style scoped src="~/assets/account-panels.css"></style>
<style scoped>
.fb-kind {
  margin-bottom: 14px;
}
.fb-tech {
  margin-top: 10px;
}
.fb-trap {
  position: absolute;
  left: -9999px;
}
.fb-error {
  min-height: 1.5em;
  margin: 10px 0 0;
  color: var(--rose);
  font-family: 'Rajdhani', sans-serif;
}
.fb-thanks {
  padding: 10px 0 4px;
  outline: none;
  text-align: center;
  color: var(--cloud);
  overflow-wrap: anywhere;
}
.fb-thanks__title {
  margin: 10px 0 6px;
  font-family: 'Cinzel', serif;
  font-size: 1.05rem;
  color: var(--gold-ink);
}
</style>

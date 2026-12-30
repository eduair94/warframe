<template>
  <div v-if="!onOwnPage" :class="['ask', { 'ask--open': open }]" data-nosnippet>
    <v-btn
      v-show="!open"
      ref="button"
      class="ask__button"
      color="primary"
      variant="flat"
      height="48"
      aria-haspopup="dialog"
      :aria-label="`${t('assistant.ask')} · ${t('assistant.open')}`"
      @click="show"
    >
      <v-icon size="22">mdi-creation</v-icon>
      <span class="ask__label">{{ t('assistant.ask') }}</span>
    </v-btn>

    <section v-if="open && !full" class="ask__panel" role="dialog" :aria-label="t('assistant.title')" @keydown.esc.stop="close">
      <LazyAssistantChat variant="panel" @close="close" @toggle="expanded = true" />
    </section>
    <v-dialog v-model="full" fullscreen :close-on-back="false" :aria-label="t('assistant.title')">
      <div class="ask__full">
        <LazyAssistantChat variant="full" :can-shrink="!smAndDown" @close="close" @toggle="expanded = false" />
      </div>
    </v-dialog>
  </div>
</template>

<script setup lang="ts">
import { useDisplay } from 'vuetify'
import { PENDING_KEY } from '~/utils/assistant/site'
import { readStored } from '~/utils/safe-storage'

/**
 * The assistant, at hand on every page: a button at the bottom right that opens the chat.
 *
 * On a wide screen it is a panel that leaves the page usable. On a phone, or enlarged, it is a dialog on the
 * whole screen. Both show the same conversation (`useAssistant`). The chat and Puter are downloaded the first
 * time somebody opens it.
 */
const { t } = useI18n()
const { smAndDown } = useDisplay()
const { track } = useAnalytics()
const auth = useAuthStore()
const route = useRoute()
const getRouteBaseName = useRouteBaseName()

const open = ref(false)
const expanded = ref(false)
const button = useTemplateRef<{ $el: HTMLElement }>('button')
/** Its own page already shows the chat. */
const onOwnPage = computed(() => getRouteBaseName(route) === 'assistant')
const full = computed({
  get: () => open.value && (expanded.value || smAndDown.value),
  set: (on) => { if (!on) void close() },
})

/**
 * The whole screen is an entry of the history, as in a messaging app: "Back" closes it instead of taking
 * the person out of the site. The entry keeps the state of vue-router.
 */
const ENTRY = 'assistantFull'
let entry = false
watch(full, (on) => {
  if (on && !entry) {
    window.history.pushState({ ...window.history.state, [ENTRY]: true }, '')
    entry = true
  }
  else if (!on && entry) {
    entry = false
    // If a link of the chat already changed the page, the entry was left behind and stays as it is.
    if (window.history.state?.[ENTRY]) window.history.back()
  }
})
function onPopState(event: PopStateEvent) {
  if (!entry || event.state?.[ENTRY]) return
  entry = false
  if (smAndDown.value) void close()
  else expanded.value = false
}
onMounted(() => window.addEventListener('popstate', onPopState))
onBeforeUnmount(() => window.removeEventListener('popstate', onPopState))

function show() {
  open.value = true
  track('assistant_open')
}
async function close() {
  open.value = false
  expanded.value = false
  await nextTick()
  button.value?.$el.focus({ preventScroll: true })
}

// A sign-in that left the page comes back here, and its question has to go out.
if (readStored(PENDING_KEY, 'sessionStorage')) {
  const stop = watch(() => auth.signedIn, (on) => {
    if (!on) return
    nextTick(() => stop())
    if (!onOwnPage.value) open.value = true
  }, { immediate: true })
}

// On a phone the chat covers the page: whoever follows a link wants to see it.
watch(() => route.fullPath, () => {
  if (onOwnPage.value || (open.value && full.value)) {
    open.value = false
    expanded.value = false
  }
})
</script>

<style scoped>
.ask {
  --ask-lift: 0px;

  position: fixed;
  right: max(16px, env(safe-area-inset-right));
  bottom: calc(16px + var(--ask-lift) + env(safe-area-inset-bottom));
  /* Under the app bar (100), the drawer, the dialogs and the notices of Vuetify. */
  z-index: 99;
}

.ask__button {
  padding-inline: 16px;
  border-radius: 24px;
  box-shadow: 0 6px 20px rgb(0 0 0 / 55%);
}

.ask__label { margin-left: 8px; }

.ask__panel {
  width: min(440px, calc(100vw - 48px));
  /* 64px of the app bar and 16px of air on each side. */
  height: min(720px, calc(100dvh - 96px - var(--ask-lift)));
  overflow: hidden;
  border: 1px solid var(--orokin-line);
  border-radius: 8px;
  background: var(--void);
  box-shadow: 0 12px 40px rgb(0 0 0 / 60%);
}

.ask__full {
  height: 100%;
  background: var(--void);
}

@media (width <= 768px) {
  .ask__label { display: none; }

  .ask__button {
    width: 48px;
    min-width: 48px;
    padding: 0;
  }
}

@media print {
  .ask { display: none; }
}
</style>

<!-- What the button shares the bottom of the page with. -->
<style>
/* A notice (`v-snackbar`) is centred and up to 672px wide. Where it would reach the button or the panel, they go up. */
@media (width < 1000px) {
  body:has(.v-snackbar.v-overlay--active) .ask { --ask-lift: 92px; }
}

@media (width < 1620px) {
  body:has(.v-snackbar.v-overlay--active) .ask--open { --ask-lift: 92px; }
}

@media (width <= 600px) {
  body:has(.v-snackbar.v-overlay--active) .ask { --ask-lift: 128px; }
}

/* The last line of the page leaves its corner to the button. */
@media (width < 1290px) {
  body:has(.ask) .foot__end {
    min-height: 48px;
    padding-inline-end: 144px;
  }
}

@media (width <= 768px) {
  body:has(.ask) .foot__end { padding-inline-end: 64px; }
}
</style>

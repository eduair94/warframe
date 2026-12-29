<template>
  <div
    :class="['chat', `chat--${variant}`, { 'chat--dropping': dropping }]"
    data-testid="assistant"
    data-clarity-mask="true"
    @dragover="onDrag"
    @dragleave.self="dropping = false"
    @drop="onDrop"
  >
    <aside v-if="wide" class="chat__side" :aria-label="t('assistant.history.title')">
      <AssistantHistory @choose="choose" @sign-in="signingIn = true" />
    </aside>
    <div class="chat__main">
      <header class="chat__bar">
        <v-btn
          v-if="inHistory"
          icon="mdi-arrow-left"
          variant="text"
          size="small"
          :aria-label="t('assistant.back')"
          @click="view = 'chat'"
        />
        <component :is="variant === 'page' ? 'h2' : 'p'" class="chat__title">
          {{ inHistory ? t('assistant.history.title') : chat.title || t('assistant.title') }}
        </component>
        <v-btn v-for="action in actions" :key="action.icon" :icon="action.icon" variant="text" size="small" :aria-label="action.label" :title="action.label" @click="action.run" />
      </header>

      <AssistantHistory v-if="inHistory" class="chat__scroll" @choose="choose" @sign-in="signingIn = true" />
      <template v-else>
        <!-- Only the text of the answer. The cards stay in reading order, below. -->
        <div class="chat__announce" aria-live="polite">{{ announcement }}</div>
        <div ref="scroller" :class="['chat__scroll', 'chat__flow', { 'chat__flow--welcome': !turns.length }]">
          <div v-if="!turns.length" class="chat__welcome">
            <p class="chat__hello">{{ t('assistant.welcome.title') }}</p>
            <p class="chat__lead">{{ t('assistant.welcome.lead') }}</p>
          </div>

          <div v-for="(turn, index) in turns" :key="turn.id" class="chat__turn">
            <div class="chat__asked">
              <AssistantPictures v-if="turn.images" :images="turn.images" />
              <p v-if="turn.question" class="chat__question">{{ turn.question }}</p>
            </div>
            <AssistantAnswer
              v-if="turn.answer"
              :answer="turn.answer"
              :saved="!fresh.has(turn.id)"
              :can-follow="index === turns.length - 1 && !busy && connected"
              @ask="assistant.send($event)"
            />
            <v-alert
              v-else-if="turn.unanswered"
              type="warning"
              variant="tonal"
              density="compact"
              data-testid="assistant-unanswered"
            >
              <p class="chat__reason">{{ t(`assistant.fail.${turn.unanswered}`) }}</p>
              <!-- For an account there is the card below. Asking again would get the same answer. -->
              <v-btn
                v-if="!(turn.unanswered === 'account' && needsAccount)"
                size="small"
                variant="outlined"
                prepend-icon="mdi-refresh"
                :disabled="busy"
                @click="assistant.send(turn.question, turn.id)"
              >
                {{ t('assistant.retry') }}
              </v-btn>
            </v-alert>
            <ul v-else class="chat__steps">
              <li v-for="step in steps" :key="step.id" :class="['chat__step', `chat__step--${step.state}`]">
                <v-progress-circular v-if="step.state === 'running'" indeterminate size="14" width="2" />
                <v-icon v-else size="15">{{ step.state === 'error' ? 'mdi-alert-circle-outline' : FAMILY_ICONS[step.family] }}</v-icon>
                <span>{{ t(`assistant.step.${step.family}`) }}<template v-if="step.detail">: {{ step.detail }}</template></span>
              </li>
              <li v-if="!steps.some(step => step.state === 'running')" class="chat__step chat__step--running">
                <v-progress-circular indeterminate size="14" width="2" />
                <span>{{ t(steps.length ? 'assistant.writing' : 'assistant.thinking') }}</span>
              </li>
            </ul>
          </div>

          <!-- Here and not in the foot: the foot does not scroll, and when it grew it squashed what is above.
               One card at a time: without an account, an AI to connect does not help yet. -->
          <AssistantSignIn v-if="needsAccount" @open="signingIn = true" />
          <AssistantConnect v-else-if="!connected" :waiting="waiting?.for === 'engine'" />
          <ul v-if="!turns.length" class="chat__starters">
            <li v-for="starter in starters" :key="starter.key">
              <button type="button" class="chat__starter" :disabled="Boolean(engine.connecting)" @click="assistant.send(starter.text)">
                <v-icon size="18">{{ starter.icon }}</v-icon>
                <span>{{ starter.text }}</span>
              </button>
            </li>
          </ul>
        </div>

        <footer class="chat__foot">
          <v-alert
            v-if="problem"
            type="warning"
            variant="tonal"
            density="compact"
            closable
            :close-label="t('assistant.dismiss')"
            @click:close="problem = ''"
          >
            {{ t(`assistant.fail.${problem}`) }}
          </v-alert>
          <form class="chat__composer" @submit.prevent="assistant.submit()" @paste="onPaste">
            <AssistantAttach ref="attach" v-model="pictures" />
            <v-textarea
              ref="box"
              v-model="draft"
              class="chat__box"
              :aria-label="t('assistant.placeholder')"
              :placeholder="t('assistant.placeholder')"
              rows="1"
              max-rows="6"
              maxlength="6000"
              auto-grow
              density="compact"
              variant="plain"
              hide-details
              @keydown.enter.exact="onEnter"
            />
            <div class="chat__tools">
              <v-btn
                icon="mdi-image-plus-outline"
                variant="text"
                size="small"
                :aria-label="t('assistant.attach.add')"
                :title="t('assistant.attach.add')"
                @click="attach?.pick()"
              />
              <v-menu v-if="connected" location="top start" max-height="360">
                <template #activator="{ props: menu }">
                  <v-btn
                    v-bind="menu"
                    class="chat__engine"
                    variant="text"
                    size="small"
                    append-icon="mdi-chevron-down"
                    :disabled="busy"
                    :aria-label="t('assistant.changeModel', { model: shortModel(engine.model) })"
                  >
                    {{ shortModel(engine.model) }}
                  </v-btn>
                </template>
                <v-list density="compact" data-clarity-mask="true">
                  <v-list-subheader>{{ engineName }}</v-list-subheader>
                  <v-list-item
                    v-for="model in engine.models"
                    :key="model"
                    :active="model === engine.model"
                    :title="shortModel(model)"
                    @click="assistant.pickModel(model)"
                  />
                  <v-divider />
                  <v-list-item
                    prepend-icon="mdi-logout"
                    :title="t('assistant.leave')"
                    :subtitle="engine.person"
                    @click="assistant.leave()"
                  />
                </v-list>
              </v-menu>
              <v-btn
                v-if="busy"
                class="chat__send"
                icon="mdi-stop"
                variant="tonal"
                size="small"
                data-testid="assistant-stop"
                :aria-label="t('assistant.stop')"
                :title="t('assistant.stop')"
                @click="stop"
              />
              <v-btn
                v-else
                type="submit"
                class="chat__send"
                icon="mdi-arrow-up"
                color="primary"
                variant="flat"
                size="small"
                :disabled="!ready"
                :aria-label="t('assistant.send')"
                :title="t('assistant.send')"
              />
            </div>
          </form>
          <p v-if="freeLeft !== null" class="chat__note chat__trial" data-testid="assistant-trial">
            {{ t('assistant.trial', { left: freeLeft, max: FREE_QUESTIONS }) }}
            <button type="button" @click="signingIn = true">{{ t('assistant.signin.button') }}</button>
          </p>
          <p class="chat__note">
            {{ t(connected ? 'assistant.disclaimer' : 'assistant.connect.privacy') }}
            <NuxtLink :to="localePath('/privacy')">{{ t('assistant.privacy') }}</NuxtLink>
          </p>
        </footer>
      </template>
    </div>
    <AuthDialog v-model="signingIn" />
  </div>
</template>

<script setup lang="ts">
import { useDisplay } from 'vuetify'
import { PROVIDERS } from '~/utils/assistant/providers'
import { FAMILY_ICONS, STARTERS } from '~/utils/assistant/site'
import { FREE_QUESTIONS } from '~/utils/assistant/trial'

/**
 * The conversation with the assistant. `data-clarity-mask` keeps it out of the Clarity recordings.
 *
 * The state lives in `useAssistant`. This component only draws it, so it can close and open again somewhere
 * else without losing anything.
 */
const props = defineProps<{
  /** `panel` at the side, `full` on the whole screen, `page` inside `/assistant`. */
  variant: 'panel' | 'full' | 'page'
  canShrink?: boolean
}>()
const emit = defineEmits<{ close: [], toggle: [] }>()

const { t } = useI18n()
const { smAndDown, mdAndUp } = useDisplay()
const route = useRoute()
const localePath = useLocalePath()
const assistant = useAssistant()
const { engine, chat, turns, busy, steps, problem, draft, pictures, announcement, fresh, waiting, list, freeLeft, needsAccount, signedIn } = assistant

const signingIn = ref(false)
watch(signedIn, on => on && (signingIn.value = false))

const view = ref<'chat' | 'history'>('chat')
/** With room, the conversations are in view at the side. Without it, they are another view. */
const wide = computed(() => props.variant !== 'panel' && mdAndUp.value)
const inHistory = computed(() => view.value === 'history' && !wide.value)
const scroller = useTemplateRef<HTMLElement>('scroller')
const box = useTemplateRef<{ focus: () => void }>('box')
const attach = useTemplateRef<{ add: (files: File[]) => void, pick: () => void }>('attach')

const connected = computed(() => Boolean(engine.id))
const ready = computed(() => Boolean(draft.value.trim() || pictures.value.length))
const engineName = computed(() => engine.id === 'puter' ? 'Puter' : engine.id ? PROVIDERS[engine.id].name : '')
/** The model without the name of its folder: "openai/gpt-oss-120b". */
const shortModel = (model: string) => model.replace(/^~?.*\//, '')

/** The buttons of the bar, in order. */
const actions = computed(() => {
  const chatting = !wide.value && !inHistory.value
  const panel = props.variant === 'panel'
  return [
    chatting && list.value.length && { icon: 'mdi-history', label: t('assistant.history.title'), run: () => (view.value = 'history') },
    chatting && turns.value.length && { icon: 'mdi-plus', label: t('assistant.newChat'), run: () => choose('') },
    (panel || props.canShrink) && {
      icon: panel ? 'mdi-fullscreen' : 'mdi-fullscreen-exit',
      label: t(panel ? 'assistant.expand' : 'assistant.shrink'),
      run: () => emit('toggle'),
    },
    props.variant !== 'page' && { icon: 'mdi-close', label: t('assistant.close'), run: () => emit('close') },
  ].filter(action => Boolean(action)) as { icon: string, label: string, run: () => void }[]
})

/** On the page of a record, the first question is about it. */
const onRecord = computed(() => props.variant !== 'page' && (Object.values(route.params).some(Boolean) || Boolean(route.query.weapon)))
const starters = computed(() => [
  ...(onRecord.value ? [['page', 'mdi-file-document-outline'] as [string, string]] : []),
  ...STARTERS,
].slice(0, wide.value ? 6 : 4).map(([key, icon]) => ({ key, icon, text: t(`assistant.start.${key}`) })))

function focusBox() {
  // On a phone the keyboard would cover the answer.
  if (!smAndDown.value) nextTick(() => box.value?.focus())
}

function toEnd(target: 'end' | 'answer') {
  nextTick(() => {
    const root = scroller.value
    if (!root) return
    const last = root.querySelector<HTMLElement>('.chat__turn:last-of-type')
    // A long answer is read from its question, not from its last line.
    const top = target === 'answer' && last ? last.offsetTop - 12 : root.scrollHeight
    root.scrollTo({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
  })
}

watch(() => turns.value.at(-1)?.at, () => toEnd(turns.value.at(-1)?.answer ? 'answer' : 'end'))
watch(() => steps.value.length, length => length && toEnd('end'))
// A new chat starts with the welcome, which is read from the top.
watch(() => chat.value.id, () => turns.value.length ? toEnd('end') : scroller.value?.scrollTo(0, 0))
onMounted(() => {
  void assistant.start()
  if (turns.value.length) toEnd(busy.value ? 'end' : 'answer')
  if (props.variant !== 'page') focusBox()
})
watch(connected, on => on && props.variant !== 'page' && focusBox())

async function choose(id: string) {
  view.value = 'chat'
  if (id) await assistant.openChat(id)
  else assistant.newChat()
  focusBox()
}

function stop() {
  assistant.stop()
  focusBox()
}

function onEnter(event: KeyboardEvent) {
  // An Enter that picks a Japanese or Chinese word does not send.
  if (event.isComposing) return
  event.preventDefault()
  assistant.submit()
}

/** Text copied from a document also brings its picture: there the text counts. */
function onPaste(event: ClipboardEvent) {
  const files = [...(event.clipboardData?.files ?? [])]
  if (!files.length || event.clipboardData?.getData('text/plain')) return
  event.preventDefault()
  attach.value?.add(files)
}
const dropping = ref(false)
const bringsFiles = (event: DragEvent) => Boolean(event.dataTransfer?.types.includes('Files'))
function onDrag(event: DragEvent) {
  if (!bringsFiles(event)) return
  event.preventDefault()
  dropping.value = true
}
function onDrop(event: DragEvent) {
  dropping.value = false
  if (!bringsFiles(event)) return
  event.preventDefault()
  attach.value?.add([...event.dataTransfer!.files])
}
</script>

<style scoped>
.chat {
  /* The reading column: some 75 letters. With more room it does not stretch. */
  --chat-measure: 720px;
  --chat-text: 1.1rem;

  display: flex;
  height: 100%;
  min-height: 0;
  background: var(--void);
  color: var(--ink);
  font-family: var(--font-hud);
}

.chat--panel { --chat-text: 1.02rem; }

.chat__side {
  flex: 0 0 272px;
  padding: 12px;
  overflow-y: auto;
  overscroll-behavior: contain;
  border-right: 1px solid var(--orokin-dim);
}

.chat__side > * { min-height: 100%; }

.chat__main {
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  container-type: inline-size;
}

.chat--dropping { box-shadow: inset 0 0 0 3px var(--energy); }

.chat__bar {
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 52px;
  padding: 8px 8px 8px 16px;
  border-bottom: 1px solid var(--orokin-dim);
}

.chat__title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  margin: 0;
  font-family: var(--font-hud);
  font-size: 1.05rem;
  font-weight: 700;
  line-height: 1.3;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chat__announce {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}

.chat__scroll {
  position: relative;
  flex: 1;
  min-height: 0;
  padding: 16px;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.chat__flow {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

/* What is inside does not shrink: it scrolls. */
.chat__flow > * { flex-shrink: 0; }

.chat__hello {
  margin: 0 0 4px;
  color: var(--gold-ink);
  font-family: var(--font-display);
  font-size: 1.4rem;
  font-weight: 600;
  line-height: 1.25;
  text-wrap: balance;
}

.chat__lead {
  margin: 0;
  color: var(--ink-dim);
  font-size: var(--chat-text);
  line-height: 1.45;
}

.chat__starters {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.chat__starter {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  height: 100%;
  min-height: 48px;
  padding: 8px 12px;
  border: 1px solid var(--orokin-dim);
  border-radius: 6px;
  background: transparent;
  color: var(--ink);
  font: inherit;
  font-size: 1rem;
  line-height: 1.35;
  text-align: start;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}

.chat__starter:hover {
  border-color: var(--orokin-line);
  background: var(--voidglass);
}

.chat__starter:focus-visible,
.chat__trial button:focus-visible { outline: 2px solid var(--energy); outline-offset: 2px; }
.chat__starter .v-icon { color: var(--orokin); }

.chat__turn + .chat__turn { margin-top: 16px; }

.chat__asked {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
  margin-bottom: 12px;
}

.chat__question {
  max-width: 88%;
  margin: 0;
  padding: 8px 12px;
  border-radius: 10px 10px 2px 10px;
  background: var(--orokin-dim);
  font-size: var(--chat-text);
  line-height: 1.45;
  overflow-wrap: anywhere;
  white-space: pre-line;
}

.chat__reason { margin: 0 0 8px; }

.chat__steps {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.chat__step {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--ink-dim);
  font-size: 0.98rem;
  overflow-wrap: anywhere;
}

.chat__step--running { color: var(--ink); }

.chat__foot {
  display: grid;
  gap: 6px;
  padding: 8px 12px calc(12px + env(safe-area-inset-bottom));
}

.chat__composer {
  padding: 8px;
  border: 1px solid var(--orokin-line);
  border-radius: 8px;
  background: var(--voidglass);
  cursor: text;
}

.chat__composer:has(textarea:focus) { outline: 2px solid var(--energy); outline-offset: 1px; }
.chat__composer :deep(.attach) { padding: 8px 8px 0; }

/* The border is the one of the whole box: the field only holds the text. */
.chat__box :deep(.v-field) {
  --v-field-padding-start: 8px;
  --v-field-padding-end: 8px;
  --v-field-padding-top: 6px;
  --v-field-padding-bottom: 6px;
  --v-input-padding-top: 0px;
}

.chat__box :deep(.v-field__input) {
  min-height: 36px;
  padding: 6px 8px;
  mask-image: none;
  color: var(--ink);
  font-family: var(--font-hud);
  /* Under 16px, an iPhone zooms the page on focus. */
  font-size: max(16px, 1.05rem);
}

.chat__box :deep(textarea) { resize: none; }
/* Cut, not wrapped: a second line would be hidden under the edge of the box. */
.chat__box :deep(textarea::placeholder) { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

.chat__tools {
  display: flex;
  align-items: center;
  gap: 4px;
}

.chat__engine {
  min-width: 0;
  color: var(--ink-dim);
  font-weight: 500;
  letter-spacing: normal;
  text-transform: none;
}

.chat__engine :deep(.v-btn__content) {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chat__send { margin-left: auto; }

.chat__note {
  margin: 0;
  color: var(--ink-dim);
  font-size: 0.85rem;
  line-height: 1.35;
  text-align: center;
}

.chat__note a { color: inherit; }
.chat__trial { color: var(--ink); }

.chat__trial button {
  padding: 0 4px;
  border: 0;
  background: transparent;
  color: var(--gold-ink);
  font: inherit;
  text-decoration: underline;
  cursor: pointer;
}

.chat:not(.chat--panel) .chat__scroll,
.chat:not(.chat--panel) .chat__foot { padding-inline: max(16px, calc((100% - var(--chat-measure)) / 2)); }

/* The scroll bar does not move the column away from the box. */
.chat:not(.chat--panel) .chat__scroll { scrollbar-gutter: stable both-edges; }
.chat:not(.chat--panel) .chat__flow { padding-inline: 16px; }

.chat:not(.chat--panel) .chat__flow > * {
  width: 100%;
  max-width: var(--chat-measure);
  margin-inline: auto;
}

/* With room, the welcome is in the middle. `safe`: when it does not fit, it starts at the top. */
.chat--page .chat__flow--welcome { justify-content: safe center; }

@container (width >= 560px) {
  .chat__starters { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>

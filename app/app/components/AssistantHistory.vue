<template>
  <div class="history">
    <v-btn class="history__new" variant="outlined" prepend-icon="mdi-plus" @click="emit('choose', '')">
      {{ t('assistant.newChat') }}
    </v-btn>

    <ul class="history__list">
      <li v-for="row in list" :key="row.id" :class="['history__row', { 'history__row--on': row.id === chat.id }]">
        <v-text-field
          v-if="editing === row.id"
          v-model="name"
          :label="t('assistant.history.name')"
          density="compact"
          variant="outlined"
          hide-details
          maxlength="80"
          autofocus
          @keydown.enter.prevent="saveName"
          @keydown.esc.stop="editing = ''"
          @blur="saveName"
        />
        <template v-else>
          <button
            type="button"
            class="history__open"
            :aria-current="row.id === chat.id || undefined"
            @click="emit('choose', row.id)"
          >
            <span class="history__title">{{ row.title || t('assistant.history.untitled') }}</span>
            <span class="history__when">{{ when(row.updatedAt) }}</span>
          </button>
          <span class="history__actions">
            <v-btn
              icon="mdi-pencil"
              variant="text"
              size="x-small"
              :aria-label="t('assistant.history.rename', { title: row.title })"
              @click="edit(row)"
            />
            <v-btn
              icon="mdi-delete-outline"
              variant="text"
              size="x-small"
              :aria-label="t('assistant.history.delete', { title: row.title })"
              @click="drop(row.id)"
            />
          </span>
        </template>
      </li>
    </ul>
    <p v-if="!list.length" class="history__note">{{ t('assistant.history.empty') }}</p>

    <section class="history__where">
      <v-switch
        v-if="signedIn"
        :model-value="sync"
        :label="t('assistant.history.sync')"
        color="primary"
        density="compact"
        hide-details
        @update:model-value="setSync(Boolean($event))"
      />
      <p class="history__note">
        {{ t(`assistant.history.home.${home}`) }}
        <button v-if="accounts && !signedIn" type="button" class="history__link" @click="emit('signIn')">
          {{ t('assistant.history.signIn') }}
        </button>
      </p>
      <template v-if="list.length">
        <v-btn v-if="!confirming" variant="text" size="small" prepend-icon="mdi-delete-outline" @click="confirming = true">
          {{ t('assistant.history.clear') }}
        </v-btn>
        <div v-else class="history__confirm" role="alert">
          <p>{{ t(account ? 'assistant.history.clearAccount' : 'assistant.history.clearHere', { count: list.length }) }}</p>
          <v-btn size="small" variant="outlined" @click="clearAll">{{ t('assistant.history.clearYes') }}</v-btn>
          <v-btn size="small" variant="text" @click="confirming = false">{{ t('assistant.history.clearNo') }}</v-btn>
        </div>
      </template>
    </section>

    <v-alert v-if="failed" type="warning" variant="tonal" density="compact">{{ t('assistant.history.failed') }}</v-alert>
    <v-alert v-if="undoable" density="compact" variant="tonal" class="history__undo" role="status">
      <span>{{ t('assistant.history.deleted') }}</span>
      <v-btn size="small" variant="text" @click="settle('undo')">{{ t('assistant.history.undo') }}</v-btn>
    </v-alert>
  </div>
</template>

<script setup lang="ts">
import type { ChatSummary } from '~/utils/assistant/chats'

/** The saved conversations: open, name, delete with "Undo", and where they are kept. */
const emit = defineEmits<{ choose: [id: string], signIn: [] }>()

const { t, locale } = useI18n()
const { list, home, sync, account, signedIn, accounts, chat, setSync, rename, remove, clear } = useAssistant()

const editing = ref('')
const name = ref('')
const failed = ref(false)
const confirming = ref(false)
const historyIds = () => list.value.map(row => row.id).sort().join(',')
watch([account, historyIds], () => { confirming.value = false }, { flush: 'sync' })

const when = (at: number) => {
  const date = new Date(at)
  const today = date.toDateString() === new Date().toDateString()
  return new Intl.DateTimeFormat(locale.value, today ? { hour: 'numeric', minute: '2-digit' } : { day: 'numeric', month: 'short' }).format(date)
}

function edit(row: ChatSummary) {
  editing.value = row.id
  name.value = row.title
}
async function saveName() {
  const id = editing.value
  editing.value = ''
  if (id && name.value.trim()) await attempt(() => rename(id, name.value))
}
async function attempt(run: () => Promise<unknown>) {
  failed.value = false
  try {
    await run()
  }
  catch {
    failed.value = true
  }
}

/** It leaves the list at once, and for good when the notice closes. */
const UNDO_MS = 8000
const undoable = shallowRef<Awaited<ReturnType<typeof remove>>>()
let timer: ReturnType<typeof setTimeout> | undefined
async function settle(how: 'commit' | 'undo' = 'commit') {
  clearTimeout(timer)
  const last = undoable.value
  undoable.value = undefined
  if (last) await attempt(last[how])
}
async function drop(id: string) {
  await settle()
  await attempt(async () => {
    undoable.value = await remove(id)
    timer = setTimeout(settle, UNDO_MS)
  })
}
onBeforeUnmount(() => settle())

async function clearAll() {
  if (!confirming.value) return
  confirming.value = false
  await attempt(clear)
}
</script>

<style scoped>
.history {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.history__new {
  flex: none;
  border-color: var(--orokin-line);
}

.history__list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.history__row {
  position: relative;
  display: flex;
  align-items: center;
  min-height: 44px;
  padding-inline: 8px;
  border-radius: 6px;
}

.history__row:hover { background: var(--voidglass); }
.history__row--on { background: var(--orokin-dim); }
.history__row--on .history__title { font-weight: 700; }
.history__actions { flex: none; }

/* With a mouse, the actions take the place of the date only in the row pointed at. */
@media (hover: hover) {
  .history__actions {
    position: absolute;
    right: 4px;
    opacity: 0;
  }

  .history__row:is(:hover, :focus-within) .history__actions { opacity: 1; }
  .history__row:is(:hover, :focus-within) .history__when { visibility: hidden; }
  .history__row:is(:hover, :focus-within) .history__open { padding-right: 24px; }
}

.history__open {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-width: 0;
  min-height: 44px;
  padding: 8px 0;
  border: 0;
  background: transparent;
  color: var(--ink);
  font: inherit;
  text-align: start;
  cursor: pointer;
}


.history__title {
  overflow: hidden;
  font-size: 0.98rem;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.history__when {
  flex: none;
  color: var(--ink-dim);
  font-size: 0.85rem;
}

.history__note {
  margin: 0;
  color: var(--ink-dim);
  font-size: 0.88rem;
  line-height: 1.4;
}

.history__where {
  display: grid;
  justify-items: start;
  gap: 8px;
  margin-top: auto;
  padding-top: 12px;
  border-top: 1px solid var(--orokin-dim);
}

.history__link {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--gold-ink);
  font: inherit;
  text-align: start;
  text-decoration: underline;
  cursor: pointer;
}

.history__confirm {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  color: var(--ink);
  font-size: 0.95rem;
}

.history__confirm p {
  flex-basis: 100%;
  margin: 0;
}

.history__undo {
  position: sticky;
  bottom: 0;
  background: var(--voidglass);
}

.history__undo :deep(.v-alert__content) {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
</style>

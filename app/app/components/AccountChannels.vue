<template>
  <section id="alert-channels" class="ac-sec">
    <h2 class="ac-sec__title">{{ t('access.channels.title') }}</h2>
    <p class="ac-sec__lede">
      {{ t('access.channels.lede') }}
      <nuxt-link class="ac-link" :to="localePath('/portfolio')">{{ t('access.channels.alerts') }} →</nuxt-link>
    </p>

    <p v-if="!state" class="ac-block__body">{{ error || t('access.loading') }}</p>
    <div v-else class="ch-grid">
      <AccountChannel
        v-for="name in shown"
        :key="name"
        :name="name"
        :channel="state.channels[name]"
        :task="tasks[name]"
        @turn-on="(url) => turnOn(name, url)"
        @turn-off="turnOff(name)"
        @test="test(name)"
      />
      <div class="an-block ch-push">
        <div class="an-block__lbl"><v-icon size="16" aria-hidden="true">mdi-bell-ring-outline</v-icon> {{ t('access.channels.push.name') }}</div>
        <p class="ac-block__body">{{ t('access.channels.push.text') }}</p>
        <nuxt-link class="ac-btn ac-btn--ghost" :to="localePath('/portfolio')">{{ t('access.channels.push.open') }}</nuxt-link>
      </div>
    </div>

    <div v-if="state && viewer === 'free'" class="an-block ch-weekly">
      <div class="an-block__lbl"><v-icon size="16" aria-hidden="true">mdi-chart-line</v-icon> {{ t('adFree.weeklyTitle') }}</div>
      <p class="ac-block__body">{{ t('adFree.weeklyText') }}</p>
      <v-switch
        :model-value="state.weekly"
        :label="t('adFree.weeklyTitle')"
        :disabled="weeklyTask.busy"
        :error-messages="weeklyTask.error"
        color="var(--gold-ink)"
        density="compact"
        hide-details="auto"
        inset
        @update:model-value="(on) => setWeekly(!!on)"
      />
    </div>

    <template v-if="events?.length">
      <h3 class="ch-sub">{{ t('access.history.title') }}</h3>
      <div class="an-tablewrap">
        <table class="an-table is-cards">
          <thead>
            <tr>
              <th class="col-name">{{ t('access.history.alert') }}</th>
              <th>{{ t('access.history.when') }}</th>
              <th>{{ t('access.history.sent') }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="event in events" :key="event.id">
              <td class="col-name" :data-label="t('access.history.alert')">
                <b>{{ event.title }}</b>
                <div class="ch-body">{{ event.body }}</div>
              </td>
              <td :data-label="t('access.history.when')">{{ dayjs(event.at).fromNow() }}</td>
              <td :data-label="t('access.history.sent')">
                <span v-for="one in event.deliveries" :key="one.channel" class="ch-delivery" :class="`is-${one.state}`" :title="one.error ?? undefined">
                  {{ t(`access.channels.${one.channel}.name`) }}: {{ t(`access.history.states.${one.state}`) }}
                </span>
                <span v-if="!event.deliveries.length">—</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>

    <ShownOnceDialog v-model="secret" :title="t('access.channels.webhook.secretTitle')">
      <p>{{ t('access.channels.webhook.secretText') }}</p>
      <nuxt-link class="ac-link" :to="localePath('/developers#webhooks')" @click="secret = ''">{{ t('access.keys.guide') }} →</nuxt-link>
    </ShownOnceDialog>
  </section>
</template>

<script setup lang="ts">
import dayjs from 'dayjs'
import type { ChannelName, ChannelsState } from './AccountChannel.vue'

/** Where price alerts go besides the browser: email, Discord, Telegram, webhook and RSS, and what was sent. */
interface AlertEvent {
  id: string
  at: string
  title: string
  body: string
  deliveries: { channel: ChannelName, state: string, error: string | null }[]
}
const NAMES: ChannelName[] = ['email', 'discord', 'telegram', 'webhook', 'rss']
const HISTORY_ROWS = 15

const { t, locale } = useI18n()
const localePath = useLocalePath()
const { trackAction } = useAnalytics()
const { call } = useUserApi()
const { error, run } = useAccountTask()
const { viewer } = useAdFree()
const weeklyTask = reactive(useAccountTask())

const state = ref<ChannelsState | null>(null)
const events = ref<AlertEvent[] | null>(null)
/** The signing secret of a webhook, while it is on screen. */
const secret = ref('')
// Each box has its own state, so a failed test of one does not write under another.
const newTask = () => reactive({ ...useAccountTask(), tested: false })
const tasks = Object.fromEntries(NAMES.map(name => [name, newTask()])) as Record<ChannelName, ReturnType<typeof newTask>>

/** What the site cannot send right now is not offered, unless it was already on. */
const shown = computed(() => NAMES.filter(name => state.value?.available[name] || state.value?.channels[name]))

async function load() {
  await run(async () => { state.value = await call<ChannelsState>('/me/channels') })
  events.value = (await call<{ events: AlertEvent[] }>('/me/alerts/events').catch(() => null))?.events.slice(0, HISTORY_ROWS) ?? null
}

async function turnOn(name: ChannelName, url: string) {
  // Opened by the click itself: after the request, a phone's browser would block it as a pop-up.
  const tab = name === 'telegram' ? window.open('', '_blank') : null
  const done = await tasks[name].run(async () => {
    if (name === 'telegram') {
      const link = (await call<{ url: string }>('/me/channels/telegram/link', { method: 'POST' })).url
      if (tab) tab.location.href = link
      else location.href = link
      return
    }
    const answer = await call<ChannelsState & { secret?: string }>(`/me/channels/${name}`, { method: 'PUT', body: { url, locale: locale.value } })
    state.value = answer
    secret.value = answer.secret ?? ''
  }, { bad_request: t(`access.channels.${name}.refused`) })
  if (done) trackAction('alert_channel_on', { channel: name })
  else tab?.close()
}

const turnOff = (name: ChannelName) => tasks[name].run(async () => {
  tasks[name].tested = false
  state.value = await call<ChannelsState>(`/me/channels/${name}`, { method: 'DELETE' })
  trackAction('alert_channel_off', { channel: name })
})

const test = (name: ChannelName) => tasks[name].run(async () => {
  tasks[name].tested = false
  await call(`/me/channels/${name}/test`, { method: 'POST' })
  tasks[name].tested = true
  // A test that arrives turns a paused channel on again.
  if (state.value?.channels[name]?.active === false) state.value = await call<ChannelsState>('/me/channels')
  trackAction('alert_channel_test', { channel: name })
})

const setWeekly = (on: boolean) => weeklyTask.run(async () => {
  state.value = await call<ChannelsState>('/me/weekly', { method: 'PUT', body: { on } })
  trackAction('weekly_summary', { on })
})

// Telegram is connected in another app: look again when the person comes back.
function onVisible() {
  if (document.visibilityState === 'visible' && !state.value?.channels.telegram) void load()
}
onMounted(() => {
  void load()
  document.addEventListener('visibilitychange', onVisible)
})
onBeforeUnmount(() => document.removeEventListener('visibilitychange', onVisible))
</script>

<style scoped src="~/assets/account-panels.css"></style>
<style scoped>
.ch-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
}
/* The last box fills its row, whatever number of channels is on offer. */
.ch-push:nth-child(3n + 2) {
  grid-column: span 2;
}
.ch-push:nth-child(3n + 1) {
  grid-column: span 3;
}
.ch-push {
  display: flex;
  flex-direction: column;
}
.ch-push .ac-btn {
  margin-top: auto;
  align-self: flex-start;
  text-decoration: none;
}
.ch-sub {
  margin: 24px 0 10px;
  font-family: 'Cinzel', serif;
  font-size: 1rem;
  color: var(--gold-ink);
}
.ch-body {
  color: var(--ink-dim);
  font-size: 0.86rem;
  white-space: pre-line;
}
.ch-weekly {
  margin-top: 14px;
}
.ch-delivery {
  display: block;
  font-size: 0.86rem;
}
.ch-delivery.is-sent {
  color: var(--energy);
}
.ch-delivery.is-failed {
  color: var(--rose);
}
@media (max-width: 960px) {
  .ch-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .ch-push:nth-child(n) {
    grid-column: auto;
  }
  .ch-push:nth-child(odd) {
    grid-column: span 2;
  }
}
@media (max-width: 600px) {
  .ch-grid {
    grid-template-columns: minmax(0, 1fr);
  }
  .ch-push:nth-child(n) {
    grid-column: auto;
  }
}
</style>

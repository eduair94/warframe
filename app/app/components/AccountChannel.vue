<template>
  <form class="an-block ch" @submit.prevent="emit('turnOn', url)">
    <div class="an-block__lbl">
      <v-icon size="16" aria-hidden="true">{{ ICONS[name] }}</v-icon> {{ t(`access.channels.${name}.name`) }}
      <span v-if="channel" class="ch__state" :class="{ 'is-off': paused }">{{ t(paused ? 'access.channels.paused' : 'access.channels.on') }}</span>
    </div>
    <p class="ac-block__body">{{ t(`access.channels.${name}.text`) }}</p>

    <template v-if="channel">
      <div class="ch__target">
        <span>{{ channel.address ?? channel.target ?? channel.url }}</span>
        <CopyButton v-if="channel.url" :value="channel.url" :label="t('access.copy')" />
      </div>
      <p v-if="paused" class="ac-error">{{ t('access.channels.pausedText') }}</p>
    </template>
    <v-text-field
      v-else-if="EXAMPLES[name]"
      v-model="url"
      class="ch__url"
      type="url"
      variant="outlined"
      density="compact"
      hide-details
      persistent-placeholder
      required
      :label="t('access.channels.address')"
      :placeholder="EXAMPLES[name]"
    />

    <p class="ch__say" :class="task.error ? 'is-bad' : 'is-ok'" role="status">{{ task.error || (task.tested ? t('access.channels.tested') : '') }}</p>
    <div class="ch__actions">
      <template v-if="channel">
        <button v-if="name !== 'rss'" type="button" class="ac-btn ac-btn--ghost" :disabled="task.busy" @click="emit('test')">{{ t('access.channels.test') }}</button>
        <button type="button" class="ac-btn ac-btn--danger" :disabled="task.busy" @click="emit('turnOff')">{{ t('access.channels.turnOff') }}</button>
      </template>
      <button v-else type="submit" class="ac-btn ac-btn--gold" :disabled="task.busy">{{ t(`access.channels.${name}.turnOn`) }}</button>
    </div>
  </form>
</template>

<script lang="ts">
export type ChannelName = 'email' | 'discord' | 'telegram' | 'webhook' | 'rss'
export interface ChannelState {
  address?: string
  target?: string
  url?: string
  /** Off after a day of failures. */
  active?: boolean
}
export interface ChannelsState {
  available: Record<ChannelName, boolean>
  channels: Record<ChannelName, ChannelState | null>
  /** The weekly summary of an account with a paid period. */
  weekly: boolean
}
</script>

<script setup lang="ts">
const ICONS: Record<ChannelName, string> = { email: 'mdi-email-outline', discord: 'mdi-message-text-outline', telegram: 'mdi-send-outline', webhook: 'mdi-webhook', rss: 'mdi-rss' }
const EXAMPLES: Partial<Record<ChannelName, string>> = { discord: 'https://discord.com/api/webhooks/…', webhook: 'https://example.com/warframe-alerts' }

const props = defineProps<{ name: ChannelName, channel: ChannelState | null, task: { busy: boolean, error: string, tested: boolean } }>()
const emit = defineEmits<{ turnOn: [url: string], turnOff: [], test: [] }>()
const { t } = useI18n()
const url = ref('')
const paused = computed(() => props.channel?.active === false)
// The address of a Discord webhook is a secret: it does not stay in the page once it is saved.
watch(() => props.channel, (on) => { if (on) url.value = '' })
</script>

<style scoped src="~/assets/account-panels.css"></style>
<style scoped>
.ch {
  display: flex;
  flex-direction: column;
}
.ch__state {
  margin-left: 6px;
  color: var(--energy);
}
.ch__state.is-off {
  color: var(--rose);
}
.ch__target {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--ink);
  font-family: 'Rajdhani', sans-serif;
}
.ch__target span {
  min-width: 0;
  overflow-wrap: anywhere;
}
.ch__url {
  flex: none;
  margin-top: 6px;
}
.ch__say {
  margin: 8px 0;
  font-family: 'Rajdhani', sans-serif;
  font-size: 0.88rem;
}
.ch__say.is-ok {
  color: var(--energy);
}
.ch__say.is-bad {
  color: var(--rose);
}
.ch__say:empty {
  margin: 0 0 10px;
}
.ch__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: auto;
}
</style>

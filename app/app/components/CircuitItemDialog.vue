<!-- One item of the Circuit rotation (/circuit): when it is available, a calendar
     reminder for the week it comes back, and its price page on this site. -->
<template>
  <v-dialog
    :model-value="modelValue"
    max-width="440"
    :aria-label="name"
    @update:model-value="$emit('update:modelValue', $event)"
  >
    <div class="cid">
      <header class="cid__head">
        <h2 class="cid__title">{{ name }}</h2>
        <button type="button" class="cid__close" :aria-label="t('circuit.item.close')" @click="$emit('update:modelValue', false)">
          <v-icon>mdi-close</v-icon>
        </button>
      </header>
      <p v-if="activeUntilMs" class="cid__now">{{ t('circuit.item.activeUntil', { date: day(activeUntilMs) }) }}</p>
      <p class="cid__back">{{ t('circuit.item.backOn', { date: day(backMs) }) }}</p>
      <div class="cid__actions">
        <a class="cid__btn cid__btn--gold" :href="googleCalendarUrl(reminder)" target="_blank" rel="noopener" @click="trackReminder('google')">
          <v-icon size="18">mdi-bell-ring-outline</v-icon>{{ t('circuit.item.remindGoogle') }}
        </a>
        <button type="button" class="cid__btn" @click="download">
          <v-icon size="18">mdi-download-outline</v-icon>{{ t('circuit.item.remindFile') }}
        </button>
        <NuxtLink v-if="priceLink" class="cid__btn" :to="localePath(priceLink)" @click="trackAction('circuit_price', { item_name: name })">
          <v-icon size="18">mdi-chart-line</v-icon>{{ t(kind === 'incarnon' ? 'circuit.item.riven' : 'circuit.item.primeSet', { name }) }}
        </NuxtLink>
      </div>
    </div>
  </v-dialog>
</template>

<script setup lang="ts">
import { downloadCalendarFile, googleCalendarUrl } from '~/utils/calendar-reminder'
import { circuitDay, circuitPriceLink } from '~/data/circuit'

const props = defineProps<{
  modelValue: boolean
  name: string
  kind: 'incarnon' | 'warframe'
  /** Start of the next week that offers it (never the current one). */
  backMs: number
  /** Set while it is this week's reward. */
  activeUntilMs?: number
}>()
defineEmits<{ 'update:modelValue': [open: boolean] }>()
useReturnFocus(() => props.modelValue)

const { t, locale } = useI18n()
const localePath = useLocalePath()
const { trackAction } = useAnalytics()
const origin = useSiteOrigin()

const day = (ms: number) => circuitDay(ms, locale.value)
const priceLink = computed(() => circuitPriceLink(props.kind, props.name))
const reminder = computed(() => ({
  topic: 'circuit' as const,
  title: t('circuit.item.eventTitle', { name: props.name }),
  details: t('circuit.item.eventDetails'),
  startMs: props.backMs,
  url: origin + localePath('/circuit'),
}))

function trackReminder(target: 'google' | 'file') {
  trackAction('circuit_reminder', { item_name: props.name, target })
}

function download() {
  trackReminder('file')
  downloadCalendarFile(reminder.value, props.name)
}
</script>

<style scoped>
.cid {
  background: linear-gradient(180deg, var(--deep) 0%, var(--night) 100%);
  border: 1px solid rgba(var(--orokin-rgb), 0.32);
  clip-path: polygon(14px 0, 100% 0, 100% calc(100% - 14px), calc(100% - 14px) 100%, 0 100%, 0 14px);
  color: var(--ink);
  padding: 18px 20px 20px;
}
.cid__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.cid__title {
  font-family: 'Cinzel', serif;
  font-size: 1.35rem;
  line-height: 1.2;
  color: var(--gold-ink);
  overflow-wrap: anywhere;
}
.cid__close {
  flex: none;
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  color: var(--haze);
  background: none;
  border: 1px solid rgba(255, 255, 255, 0.12);
}
.cid__now {
  color: var(--energy);
  font-weight: 600;
  margin: 10px 0 0;
}
.cid__back {
  color: var(--pearl);
  margin: 6px 0 16px;
}
.cid__actions {
  display: grid;
  gap: 10px;
}
.cid__btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 46px;
  padding: 8px 14px;
  font-family: 'Rajdhani', sans-serif;
  font-weight: 700;
  font-size: 1rem;
  text-align: center;
  text-decoration: none;
  color: var(--gold-ink);
  background: rgba(var(--orokin-rgb), 0.06);
  border: 1px solid rgba(var(--orokin-rgb), 0.4);
}
.cid__btn--gold {
  color: var(--deep);
  background: #d4af55;
}
.cid__btn:hover {
  border-color: var(--gold-ink);
}
</style>

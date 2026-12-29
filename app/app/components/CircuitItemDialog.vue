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
import { calendarFile, googleCalendarUrl } from '~/utils/circuit-reminder'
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

const { t, locale } = useI18n()
const localePath = useLocalePath()
const { trackAction } = useAnalytics()
const origin = useSiteOrigin()

const day = (ms: number) => circuitDay(ms, locale.value)
const priceLink = computed(() => circuitPriceLink(props.kind, props.name))
const reminder = computed(() => ({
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
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([calendarFile(reminder.value)], { type: 'text/calendar;charset=utf-8' }))
  link.download = `circuit-${props.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.ics`
  link.click()
  // Safari still reads the address after the click returns.
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}
</script>

<style scoped>
.cid {
  background: linear-gradient(180deg, #14162a 0%, #0c0d18 100%);
  border: 1px solid rgba(200, 168, 92, 0.32);
  clip-path: polygon(14px 0, 100% 0, 100% calc(100% - 14px), calc(100% - 14px) 100%, 0 100%, 0 14px);
  color: #eef1f8;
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
  color: #e7cf95;
  overflow-wrap: anywhere;
}
.cid__close {
  flex: none;
  width: 44px;
  height: 44px;
  display: grid;
  place-items: center;
  color: #9aa0b8;
  background: none;
  border: 1px solid rgba(255, 255, 255, 0.12);
}
.cid__now {
  color: #35d6d0;
  font-weight: 600;
  margin: 10px 0 0;
}
.cid__back {
  color: #dfe3f0;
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
  color: #e7cf95;
  background: rgba(200, 168, 92, 0.06);
  border: 1px solid rgba(200, 168, 92, 0.4);
}
.cid__btn--gold {
  color: #14162a;
  background: #d4af55;
}
.cid__btn:hover {
  border-color: #e7cf95;
}
.cid__close:focus-visible,
.cid__btn:focus-visible {
  outline: 2px solid #35d6d0;
  outline-offset: 2px;
}
</style>

<!-- When Baro arrives or leaves, counted down, and where. With a reminder for the next visit. -->
<template>
  <div class="an-hero__deal bvc" :class="{ 'bvc--here': moment.here }">
    <div class="an-hero__deal-label">{{ t(moment.here ? 'baro.visit.hereLabel' : 'baro.visit.nextLabel') }}</div>
    <div v-if="moment.at" class="an-hero__deal-plat bvc__count" role="timer">{{ countdown }}</div>
    <div v-else class="bvc__unknown">{{ t('baro.visit.unknown') }}</div>
    <div v-if="moment.relay" class="bvc__place">{{ t('baro.visit.place', { relay: moment.relay, planet: moment.planet }) }}</div>
    <template v-if="moment.at">
      <div class="an-hero__deal-sub">{{ t('baro.visit.utc', { time: baroDate(moment.at, locale, 'time') }) }}</div>
      <div class="an-hero__deal-sub bvc__local">
        <client-only>{{ t('baro.visit.yourTime', { time: baroDate(moment.at, locale, 'time', localZone) }) }}</client-only>
      </div>
    </template>
    <div v-if="reminder" class="bvc__remind">
      <v-btn size="small" variant="tonal" prepend-icon="mdi-bell-ring-outline" :href="googleCalendarUrl(reminder)" target="_blank" rel="noopener" @click="trackAction('baro_reminder', { target: 'google' })">
        {{ t('baro.visit.remindGoogle') }}
      </v-btn>
      <v-btn size="small" variant="tonal" prepend-icon="mdi-download-outline" @click="download">{{ t('baro.visit.remindFile') }}</v-btn>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { BaroMoment } from '~/utils/baro'

const props = defineProps<{ moment: BaroMoment; now: number }>()
const { t, locale } = useI18n()
const localePath = useLocalePath()
const origin = useSiteOrigin()
const { trackAction } = useAnalytics()

const tick = ref(props.now)
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  tick.value = Date.now()
  timer = setInterval(() => { tick.value = Date.now() }, 1000)
})
onBeforeUnmount(() => clearInterval(timer))

const localZone = import.meta.client ? Intl.DateTimeFormat().resolvedOptions().timeZone : 'UTC'
const countdown = computed(() => {
  const parts = countdownParts(props.moment.at! - tick.value)
  return t(parts.d ? 'baro.visit.countdown' : 'baro.visit.countdownShort', parts)
})

/** Only for a visit whose date is known, and that has not started. */
const reminder = computed(() => {
  const { here, startsAt, endsAt, relay } = props.moment
  if (here || !startsAt || !endsAt || !relay) return null
  return {
    topic: 'baro' as const,
    title: t('baro.visit.eventTitle', { relay }),
    details: t('baro.visit.eventDetails'),
    startMs: startsAt,
    endMs: endsAt,
    url: origin + localePath('/baro'),
  }
})
function download() {
  trackAction('baro_reminder', { target: 'file' })
  downloadCalendarFile(reminder.value!, new Date(reminder.value!.startMs).toISOString().slice(0, 10))
}
</script>

<style scoped>
.bvc { width: 400px; max-width: 100%; }
.bvc--here { border-color: rgba(var(--energy-rgb), 0.6); }
.bvc--here .bvc__count { color: var(--energy); }
.bvc__unknown { margin: 8px 0; color: var(--gold-ink); font: 700 1.2rem/1.3 var(--font-hud); }
.bvc__place { color: var(--ink); font: 700 1.1rem/1.3 var(--font-hud); }
.bvc__local { min-height: 1.5em; }
.bvc__remind { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; margin-top: 12px; }
.bvc__remind .v-btn { color: var(--gold-ink); letter-spacing: 0.02em; text-transform: none; }
@media (width < 700px) {
  .bvc { width: 100%; }
  .bvc__remind { justify-content: flex-start; }
  .bvc__remind .v-btn { min-height: 44px; }
}
</style>

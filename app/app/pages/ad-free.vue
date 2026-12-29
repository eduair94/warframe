<!-- /ad-free — one payment, twelve months without ads. PayPal sends the buyer back here with
     ?order=, and the API asks PayPal what happened. Rules: docs/ads.md. -->
<template>
  <div class="an">
    <div class="an-console">
      <header class="an-hero">
        <div class="an-hero__text">
          <h1 class="an-title">{{ t('adFree.title') }}</h1>
          <p class="an-lede">{{ t('adFree.lede', { months: AD_FREE_MONTHS }) }}</p>
        </div>
      </header>

      <client-only>
        <v-alert v-if="notice" class="af-alert" :type="notice.type" variant="tonal" role="status">{{ notice.text }}</v-alert>
        <v-progress-linear v-if="busy === 'confirm'" indeterminate color="#e7cf95" :aria-label="t('adFree.checking')" />
        <v-alert v-if="summary?.active" class="af-alert" type="success" variant="tonal">
          {{ summary.until ? t('adFree.activeUntil', { date: day(summary.until) }) : t('adFree.activeWaiting', { months: summary.waitingMonths }) }}
        </v-alert>
      </client-only>

      <v-row class="af-row">
        <v-col cols="12" md="6">
          <section class="an-block af-box">
            <h2 class="af-title">{{ t('adFree.amountTitle') }}</h2>
            <p>{{ t('adFree.amountHelp', { months: AD_FREE_MONTHS }) }}</p>
            <v-btn-toggle v-model="amount" mandatory divided color="#e7cf95" class="af-amounts" :aria-label="t('adFree.amountTitle')" :disabled="!salesOpen">
              <v-btn v-for="value in AD_FREE_AMOUNTS" :key="value" :value="value">{{ money(value) }}</v-btn>
            </v-btn-toggle>
            <p v-if="!salesOpen">{{ t('adFree.closed') }}</p>
            <template v-else>
              <v-btn block size="large" color="#e7cf95" class="af-pay" :loading="busy === 'pay'" :disabled="busy !== ''" @click="pay">
                {{ signedIn ? t('adFree.pay', { amount: money(amount) }) : t('adFree.signIn') }}
              </v-btn>
              <p>{{ t('adFree.account') }}</p>
            </template>
          </section>
        </v-col>
        <v-col cols="12" md="6">
          <section class="an-block af-box">
            <h2 class="af-title">{{ t('adFree.factsTitle') }}</h2>
            <ul class="af-facts">
              <li>{{ t('adFree.factOnce') }}</li>
              <li>{{ t('adFree.factTools') }}</li>
              <li>{{ t('adFree.factHelp', { mail: CONTACT }) }}</li>
            </ul>
            <template v-if="summary?.payments.length">
              <h2 class="af-title">{{ t('adFree.payments') }}</h2>
              <div v-for="(p, i) in summary.payments" :key="i" class="an-block__row">
                <span>{{ p.approvedAt ? day(p.approvedAt) : '—' }}</span>
                <b>{{ money(p.amount) }} · {{ t(`adFree.status.${p.status}`) }}</b>
              </div>
            </template>
          </section>
        </v-col>
      </v-row>
    </div>
    <client-only><AuthDialog v-model="dialog" /></client-only>
  </div>
</template>

<script setup lang="ts">
import { AD_FREE_AMOUNTS, AD_FREE_MONTHS } from '~/utils/ads'

const CONTACT = 'warframe@digitalshopuy.com'

const { t, locale } = useI18n()
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const api = useUserApi()
const { track } = useAnalytics()
const { summary, salesOpen, accept, refresh } = useAdFree()

const amount = ref<number>(AD_FREE_AMOUNTS[0])
const busy = ref<'' | 'pay' | 'confirm'>('')
const dialog = ref(false)
const notice = ref<{ type: 'success' | 'info' | 'warning' | 'error'; text: string } | null>(null)
const signedIn = computed(() => auth.signedIn)

const money = (value: number) => `USD ${value}`
const day = (iso: string) => new Date(iso).toLocaleDateString(locale.value, { dateStyle: 'long' })

async function pay() {
  if (!signedIn.value) {
    dialog.value = true
    return
  }
  busy.value = 'pay'
  notice.value = null
  const answer = await api.adFreeCheckout(amount.value, locale.value)
  if (answer?.url) {
    track('begin_checkout', { value: amount.value, currency: 'USD' })
    window.location.assign(answer.url)
    return // the button keeps its spinner until PayPal's page replaces this one
  }
  busy.value = ''
  if (answer?.paid) {
    const [type, key] = RESULTS[answer.paid]
    notice.value = { type, text: t(`adFree.${key}`) }
    void refresh()
    return
  }
  notice.value = { type: 'error', text: t('adFree.startFailed') }
}

const RESULTS = {
  approved: ['success', 'approved'],
  pending: ['info', 'pending'],
  declined: ['error', 'declined'],
  unpaid: ['info', 'unpaid'],
  unknown: ['warning', 'unknown']
} as const

async function confirm(orderId: string) {
  const uid = auth.profile?.uid
  if (!uid) return
  busy.value = 'confirm'
  notice.value = { type: 'info', text: t('adFree.checking') }
  const answer = await api.adFreeConfirm(orderId)
  busy.value = ''
  if (!answer) {
    // The order stays in the address: reloading asks again.
    notice.value = { type: 'warning', text: t('adFree.failed') }
    return
  }
  const [type, key] = RESULTS[answer.result as keyof typeof RESULTS] ?? RESULTS.unknown
  notice.value = { type, text: t(`adFree.${key}`) }
  accept(uid, answer.summary)
  if (answer.result === 'approved') {
    track('purchase', { transaction_id: orderId, value: answer.amount ?? undefined, currency: 'USD' })
  }
  void router.replace({ query: {} })
}

onMounted(() => {
  const spinner = document.getElementById('spinner-wrapper')
  if (spinner) spinner.style.display = 'none'

  // Safari and Firefox bring the page back as it was left, with the spinner on.
  window.addEventListener('pageshow', onReturn)

  const orderId = typeof route.query.order === 'string' ? route.query.order : ''
  watch(() => [auth.ready, auth.profile?.uid] as const, ([ready, uid]) => {
    if (!ready) return
    if (uid) void (orderId && route.query.order ? confirm(orderId) : refresh())
    else if (orderId) notice.value = { type: 'warning', text: t('adFree.signInToCheck') }
  }, { immediate: true })
})
onBeforeUnmount(() => window.removeEventListener('pageshow', onReturn))

function onReturn(event: PageTransitionEvent) {
  if (event.persisted) busy.value = ''
}
</script>

<style scoped>
.af-alert { margin: 16px 30px 0; }
.af-row { padding: 16px 18px 24px; margin: 0; }
.af-box { height: 100%; padding: 20px; color: #cdd2e4; line-height: 1.6; }
.af-title { font-family: var(--font-display); font-size: 1.15rem; color: var(--gold-ink); margin: 0 0 8px; }
.af-facts { padding-left: 20px; margin-bottom: 16px; }
.af-facts li { margin-bottom: 8px; overflow-wrap: anywhere; }
.af-amounts { width: 100%; margin: 14px 0; }
.af-amounts .v-btn { flex: 1; }
.af-pay { margin-bottom: 12px; color: #14162a !important; font-weight: 700; }
@media (max-width: 600px) {
  .af-alert { margin-inline: 14px; }
  .af-row { padding-inline: 4px; }
}
</style>

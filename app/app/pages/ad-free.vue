<!-- /ad-free — one payment, twelve months without ads and with the extras. PayPal and NOWPayments send
     the buyer back here with ?order=, and the API asks them what happened. Rules: docs/ads.md. -->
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
        <v-alert v-else-if="incomplete" class="af-alert" type="warning" variant="tonal">{{ say('partial') }}</v-alert>
        <v-progress-linear v-if="busy === 'confirm'" indeterminate color="var(--gold-ink)" :aria-label="t('adFree.checking')" />
        <v-alert v-if="summary?.active" class="af-alert" type="success" variant="tonal">
          <p class="af-active">{{ summary.until ? t('adFree.activeUntil', { date: day(summary.until) }) : t('adFree.activeWaiting', { months: summary.waitingMonths }) }}</p>
          <NuxtLink :to="localePath('/account#alert-channels')" class="af-link">{{ t('adFree.weeklySetup') }}</NuxtLink>
        </v-alert>
      </client-only>

      <v-row class="af-row">
        <v-col cols="12" md="6">
          <section class="an-block af-box">
            <h2 class="af-title">{{ t('adFree.perksTitle') }}</h2>
            <ul class="af-perks">
              <li v-for="perk in perks" :key="perk.key">
                <v-icon size="20" color="var(--gold-ink)" aria-hidden="true">{{ perk.icon }}</v-icon>
                <span>{{ t(`adFree.perks.${perk.key}`, perk.values) }}</span>
              </li>
            </ul>
          </section>
        </v-col>
        <v-col cols="12" md="6">
          <section class="an-block af-box">
            <h2 class="af-title">{{ t('adFree.amountTitle') }}</h2>
            <p>{{ t('adFree.amountHelp', { months: AD_FREE_MONTHS }) }}</p>
            <v-btn-toggle v-model="amount" mandatory divided color="#e7cf95" class="af-amounts" role="group" :aria-label="t('adFree.amountTitle')" :disabled="!salesOpen">
              <v-btn v-for="value in AD_FREE_AMOUNTS" :key="value" :value="value" :aria-pressed="amount === value">{{ money(value) }}</v-btn>
            </v-btn-toggle>
            <p v-if="!salesOpen">{{ t('adFree.closed') }}</p>
            <template v-else>
              <v-btn v-if="!signedIn" block size="large" color="#e7cf95" class="af-pay" @click="dialog = true">{{ t('adFree.signIn') }}</v-btn>
              <template v-else>
                <v-btn
                  v-for="(method, i) in payMethods"
                  :key="method"
                  block
                  size="large"
                  color="#e7cf95"
                  class="af-pay"
                  :class="{ 'af-pay--second': i > 0 }"
                  :variant="i > 0 ? 'outlined' : 'flat'"
                  :loading="busy === method"
                  :disabled="busy !== ''"
                  @click="pay(method)"
                >
                  {{ t(`adFree.pay.${method}`, { amount: money(amount) }) }}
                </v-btn>
              </template>
              <p>{{ t('adFree.account') }}</p>
              <p v-if="payMethods.includes('crypto')">{{ t('adFree.cryptoHelp') }}</p>
            </template>
            <p><TermsNote /></p>
          </section>
        </v-col>
        <v-col cols="12" :md="summary?.payments.length ? 6 : 12">
          <section class="an-block af-box">
            <h2 class="af-title">{{ t('adFree.factsTitle') }}</h2>
            <ul class="af-facts">
              <li>{{ t('adFree.factOnce') }}</li>
              <li>{{ t('adFree.factTools') }}</li>
              <li>{{ t('adFree.factRefund', { days: REFUND_DAYS }) }}</li>
              <li>{{ t('adFree.factHelp', { mail: CONTACT_MAIL }) }}</li>
            </ul>
          </section>
        </v-col>
        <v-col v-if="summary?.payments.length" cols="12" md="6">
          <section class="an-block af-box">
            <h2 class="af-title">{{ t('adFree.payments') }}</h2>
            <div v-for="(p, i) in summary.payments" :key="i" class="an-block__row">
              <span>{{ p.approvedAt ? day(p.approvedAt) : '—' }}</span>
              <b>{{ money(p.amount) }} · {{ t(`adFree.status.${p.status}`) }}</b>
            </div>
          </section>
        </v-col>
      </v-row>
    </div>
    <client-only><AuthDialog v-model="dialog" /></client-only>
  </div>
</template>

<script setup lang="ts">
import { AD_FREE_AMOUNTS, AD_FREE_MONTHS, REFUND_DAYS, type PayMethod } from '~/utils/ads'
import { API_LIMITS, SUPPORTER } from '~/utils/apiLimits'
import { CONTACT_MAIL } from '~/utils/contact'

const { t, locale } = useI18n()
const localePath = useLocalePath()
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const api = useUserApi()
const { track } = useAnalytics()
const { summary, salesOpen, payMethods, accept, refresh } = useAdFree()

const count = (value: number) => value.toLocaleString(locale.value)
const perks = computed(() => [
  { key: 'ads', icon: 'mdi-advertisements-off', values: {} },
  { key: 'weekly', icon: 'mdi-chart-line', values: {} },
  { key: 'mails', icon: 'mdi-email-outline', values: { more: SUPPORTER.alertMails.supporter, free: SUPPORTER.alertMails.account } },
  { key: 'api', icon: 'mdi-key-plus', values: { more: count(API_LIMITS.supporter.perDay), free: count(API_LIMITS.account.perDay), keys: SUPPORTER.keys.supporter } },
  { key: 'mark', icon: 'mdi-star-four-points', values: {} }
])

const amount = ref<number>(AD_FREE_AMOUNTS[0])
const busy = ref<'' | PayMethod | 'confirm'>('')
const dialog = ref(false)
const notice = ref<{ type: 'success' | 'info' | 'warning' | 'error'; text: string } | null>(null)
const signedIn = computed(() => auth.signedIn)

/** Somebody whose coins fell short comes back later, without the order in the address. */
const incomplete = computed(() => !summary.value?.active && summary.value?.payments.some((p) => p.status === 'partial'))

const money = (value: number) => `USD ${value}`
const day = (iso: string) => new Date(iso).toLocaleDateString(locale.value, { dateStyle: 'long' })

async function pay(method: PayMethod) {
  busy.value = method
  notice.value = null
  const answer = await api.adFreeCheckout(amount.value, method, locale.value)
  if (answer?.url) {
    track('begin_checkout', { value: amount.value, currency: 'USD', payment_type: method })
    window.location.assign(answer.url)
    return // the button keeps its spinner until the payment page replaces this one
  }
  busy.value = ''
  if (answer?.paid) {
    const [type, key] = RESULTS[answer.paid]
    notice.value = { type, text: say(key) }
    void refresh()
    return
  }
  notice.value = { type: 'error', text: t('adFree.startFailed') }
}

const RESULTS = {
  approved: ['success', 'approved'],
  pending: ['info', 'pending'],
  partial: ['warning', 'partial'],
  declined: ['error', 'declined'],
  unpaid: ['info', 'unpaid'],
  unknown: ['warning', 'unknown']
} as const

const say = (key: string) => t(`adFree.${key}`, { mail: CONTACT_MAIL })

async function confirm(orderId: string, paymentId?: string) {
  const uid = auth.profile?.uid
  if (!uid) return
  busy.value = 'confirm'
  notice.value = { type: 'info', text: t('adFree.checking') }
  const answer = await api.adFreeConfirm(orderId, paymentId)
  busy.value = ''
  if (!answer) {
    // The order stays in the address: reloading asks again.
    notice.value = { type: 'warning', text: t('adFree.failed') }
    return
  }
  const [type, key] = RESULTS[answer.result as keyof typeof RESULTS] ?? RESULTS.unknown
  notice.value = { type, text: say(key) }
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

  // NOWPayments adds its `NP_id` to an address that already has a query, with `?` or with `&`.
  const back = new URLSearchParams(window.location.search.slice(1).replaceAll('?', '&'))
  const orderId = back.get('order') ?? ''
  watch(() => [auth.ready, auth.profile?.uid] as const, ([ready, uid]) => {
    if (!ready) return
    if (uid) void (orderId && route.query.order ? confirm(orderId, back.get('NP_id') ?? undefined) : refresh())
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
.af-box { height: 100%; padding: 20px; color: var(--mist); line-height: 1.6; }
.af-title { font-family: var(--font-display); font-size: 1.15rem; color: var(--gold-ink); margin: 0 0 8px; }
.af-facts { padding-left: 20px; margin-bottom: 16px; }
.af-facts li { margin-bottom: 8px; overflow-wrap: anywhere; }
.af-amounts { width: 100%; margin: 14px 0; }
.af-amounts .v-btn { flex: 1; }
.af-pay { margin-bottom: 12px; color: var(--deep) !important; font-weight: 700; }
.af-pay--second { color: var(--gold-ink) !important; }
.af-perks { display: grid; gap: 14px; margin: 0; padding: 0; list-style: none; }
.af-perks li { display: grid; grid-template-columns: 24px 1fr; gap: 12px; }
.af-active { margin: 0; }
.af-link { color: var(--gold-ink); }
@media (max-width: 600px) {
  .af-alert { margin-inline: 14px; }
  .af-row { padding-inline: 4px; }
}
</style>

<template>
  <div class="an">
    <div class="an-console">
      <header class="an-hero">
        <div class="an-hero__text">
          <h1 class="an-title">{{ t('portfolio.title') }}</h1>
          <i18n-t keypath="portfolio.intro.text" tag="p" class="an-lede">
            <template #atl><strong>{{ t('portfolio.intro.atl') }}</strong></template>
          </i18n-t>
        </div>
        <v-btn variant="outlined" color="var(--gold-ink)" height="44" prepend-icon="mdi-help-circle-outline" @click="startTour">
          {{ t('portfolio.replayTour') }}
        </v-btn>
      </header>

      <!-- Add-alert panel: category chips (step 1) -> scoped search (step 2). -->
      <section class="an-filters pf-add">
        <h2 class="an-refine__lbl">{{ t('portfolio.pickCategory') }}</h2>
        <v-chip-group
          v-model="category"
          data-tour="alerts-category"
          mandatory
          column
          selected-class="an-chip--on"
          class="an-cats"
        >
          <v-chip v-for="c in categoryOptions" :key="c" :value="c" role="button" :aria-pressed="category === c">
            {{ t('portfolio.categories.' + c) }}
          </v-chip>
        </v-chip-group>

        <div class="pf-row">
          <v-autocomplete
            v-model="pickerModel"
            data-tour="alerts-search"
            :items="searchItems"
            item-title="name"
            :filter-keys="ITEM_FILTER_KEYS"
            item-value="url_name"
            return-object
            :label="t('portfolio.addLabel')"
            :no-data-text="t(itemsStore.settled ? 'portfolio.noMatches' : 'marketFreshness.loading')"
            placeholder="Ash Prime Set"
            persistent-placeholder
            class="an-search"
            density="compact"
            hide-details
            auto-select-first
            @update:model-value="onPick"
          >
            <template #item="{ props: itemProps, item }">
              <ItemPickerOption :item="item" :item-props="itemProps" rounded="sm" />
            </template>
          </v-autocomplete>
        </div>

        <div data-tour="alerts-notify" class="pf-row">
          <v-btn
            v-if="notificationPermission !== 'granted' && notificationPermission !== 'denied'"
            color="secondary"
            variant="outlined"
            height="44"
            @click="enableAlerts"
          >
            <v-icon size="small" class="mr-1">mdi-bell-outline</v-icon>
            {{ t('portfolio.enableAlerts') }}
          </v-btn>
          <span v-else-if="pushActive" class="text-caption d-flex align-center">
            <v-icon size="small" color="green" class="mr-1">mdi-cloud-check-outline</v-icon>
            {{ t('portfolio.pushOn') }}
          </span>
          <span v-else-if="notificationPermission === 'granted'" class="text-caption d-flex align-center">
            <v-icon size="small" color="green" class="mr-1">mdi-bell-check</v-icon>
            {{ t('portfolio.alertsEnabled') }}
          </span>
          <span v-if="notificationPermission === 'denied'" class="text-caption text-error d-flex align-center">
            <v-icon size="x-small" class="mr-1">mdi-bell-off-outline</v-icon>{{ t('portfolio.pushBlocked') }}
          </span>
          <span v-else-if="!pushActive" class="text-caption text-medium-emphasis">
            <v-icon size="x-small" class="mr-1">mdi-information-outline</v-icon>{{ t('portfolio.tabOnlyNote') }}
          </span>
        </div>
      </section>

      <v-alert v-if="notificationPermission === 'unsupported'" type="info" density="compact" variant="outlined" class="ma-5">
        {{ t('portfolio.unsupported') }}
      </v-alert>

      <div v-if="!watchlist.length" class="an-empty">
        <v-icon size="40" class="mb-2 d-block mx-auto">mdi-bell-plus-outline</v-icon>
        {{ t('portfolio.empty') }}
      </div>

      <section v-else class="pf-list">
        <div class="d-flex align-center justify-space-between mb-2">
          <span class="text-caption text-medium-emphasis">{{ t('portfolio.watching', { n: watchlist.length }) }}</span>
          <span class="text-subtitle-2">{{ t('portfolio.totalValue') }} <strong>{{ allItems.length ? totalValue.toFixed(0) + 'p' : itemsStore.failed ? '—' : '…' }}</strong></span>
        </div>
        <v-row data-tour="alerts-list" dense>
          <v-col v-for="entry in enrichedWatchlist" :key="entry.url_name" cols="12" sm="6" md="4">
            <AlertCard :entry="entry" @edit="openEdit" @delete="removeItem" />
          </v-col>
        </v-row>
      </section>
    </div>

    <v-snackbar v-model="saveFailed" color="error">{{ t('account.sync.error') }}</v-snackbar>
    <AlertEditSheet v-model="sheetOpen" :entry="activeEntry" @save="saveAlert" @delete="removeFromSheet" />
  </div>
</template>

<script setup lang="ts">
import { fetchMarketData } from '~/utils/market-fetch'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { alertChange, hasAlert } from '~/utils/marketWatch'
import {
  checkAlerts,
  getWatchlist,
  removeFromWatchlist,
  requestNotificationPermission,
  addToWatchlist,
  updateEntry,
  type WatchlistEntry,
} from '../services/portfolio'
import { onSectionWrite } from '~/utils/userStorage'
import { subscribeLive } from '~/composables/useLiveFeed'
import type { LiveUpdate } from '~/utils/liveTypes'

const { t } = useI18n()
const { localItemName } = useLocalizedName()
const { categoryOf, categoryOptionsFor } = useItemCategory()
const { startTour, maybeAutoStart } = useAlertTour()
const push = usePushAlerts()
const { trackWatchlist, trackAlert, trackPush, trackAction } = useAnalytics()
const route = useRoute()
const base = useApiBase()

// Long-history analytics (atl / pctFromAtl / spark) power the all-time-low alert
// and the sheet's price context - a signal warframe.market's 90-day chart lacks.
// The saved list and editor are local. Don't hold navigation or SSR open
// while the optional, catalogue-wide price history downloads.
const { data, execute: loadHistory, status: historyState } = await useAsyncData('portfolio-market-analytics', () =>
  fetchMarketData<any>(`${base}/market_analytics`).catch(() => null),
  { server: false, immediate: false },
)
const analytics = computed<any[]>(() => (data.value && data.value.items) || [])

const itemsStore = useItemsStore()
const allItems = computed<any[]>(() => itemsStore.allItems as any[])

const watchlist = ref<WatchlistEntry[]>([])
const pickerModel = ref<any>(null)
const category = ref('All')
const sheetOpen = ref(false)
const activeUrl = ref('')
const saveFailed = ref(false)
let disposed = false
const notificationPermission = ref<string>('default')
// When true, the server delivers alerts (even tab-closed) — so the client-side
// foreground checks below are suppressed to avoid double-notifying.
const pushActive = ref(false)
let alertInterval: ReturnType<typeof setInterval> | null = null
// Real-time alert path: latest live sell price per watched item, overlaid onto the
// catalog before running the SAME client-side checkAlerts. The 60s interval stays a backstop.
const livePrices = ref<Record<string, number>>({})
const liveUnsubs = new Map<string, () => void>()

// Lightweight, searchable catalog rows (localized name baked in for the typeahead).
const lightItems = computed<any[]>(() =>
  allItems.value.map((i) => ({
    url_name: i.url_name,
    item_name: i.item_name,
    name: localItemName(i),
    tags: i.tags || [],
    thumb: i.thumb,
  })),
)
const categoryOptions = useOpeningView<string[]>('portfolio-categories', () => !!itemsStore.allItems.length, () => categoryOptionsFor(allItems.value))
// Step 2 is scoped to the chosen chip (Baymard "search within category").
const searchItems = computed<any[]>(() =>
  category.value === 'All'
    ? lightItems.value
    : lightItems.value.filter((i) => categoryOf(i.tags) === category.value),
)

const itemsByUrlName = computed<Record<string, any>>(() => {
  const map: Record<string, any> = {}
  allItems.value.forEach((i) => {
    map[i.url_name] = i
  })
  return map
})
const analyticsByUrl = computed<Record<string, any>>(() => {
  const map: Record<string, any> = {}
  analytics.value.forEach((a) => {
    map[a.url_name] = { atl: a.atl, pctFromAtl: a.pctFromAtl, sell: a.sell, spark: a.spark }
  })
  return map
})
const enrichedWatchlist = computed(() =>
  watchlist.value.map((entry) => {
    const live = itemsByUrlName.value[entry.url_name]
    const a = analyticsByUrl.value[entry.url_name]
    // Prefer the real-time sell price; fall back to catalog then analytics.
    const currentSell = livePrices.value[entry.url_name] ?? live?.market?.sell ?? a?.sell ?? null
    return {
      ...entry,
      name: localItemName(live || entry),
      thumb: live?.thumb,
      currentSell,
      value: currentSell != null ? currentSell * (entry.ownedQty || 0) : null,
      atl: a && typeof a.atl === 'number' ? a.atl : null,
      pctFromAtl: a && typeof a.pctFromAtl === 'number' ? a.pctFromAtl : null,
      spark: a?.spark || [],
    }
  }),
)
const activeEntry = computed(() => enrichedWatchlist.value.find((e) => e.url_name === activeUrl.value) ?? null)
const totalValue = computed<number>(() =>
  enrichedWatchlist.value.reduce((sum, e) => sum + (e.value || 0), 0),
)

// The watchlist is now shared storage: /vault, /account (import, sign-in merge,
// reset) and the cloud sync all write it through `utils/userStorage`. Without
// this subscription the page would keep rendering the snapshot it read on mount
// and silently re-save it over whatever arrived.
let offSectionWrite: (() => void) | null = null

function refresh() {
  watchlist.value = getWatchlist()
  if (watchlist.value.length && historyState.value === 'idle') void loadHistory()
  subscribeWatchlistLive()
  if (!activeEntry.value) sheetOpen.value = false
}

// Adding from the typeahead immediately opens the editor with the item
// pre-selected (contextual creation, à la Coinbase/Robinhood/Yahoo).
function onPick(picked: any) {
  if (!picked || !picked.url_name) return
  const result = addToWatchlist(picked)
  if (result === 'failed') {
    saveFailed.value = true
    return
  }
  if (result === 'added') {
    trackWatchlist('add', picked.item_name, { category: category.value, source: 'portfolio' })
  } else {
    refresh()
  }
  const entry = enrichedWatchlist.value.find((e) => e.url_name === picked.url_name)
  if (entry) openEdit(entry)
  // Reset the field so the same item can be re-picked later.
  pickerModel.value = null
}

// Build the server payload from the local watchlist (only rows that arm something).
function alertsPayload() {
  return watchlist.value
    .filter(hasAlert)
    .map((w) => ({
      url_name: w.url_name,
      item_name: w.item_name,
      below: w.alertBelow ?? null,
      above: w.alertAbove ?? null,
      atl: !!w.alertAtl,
    }))
}
// Mirror the local watchlist to the push backend whenever it changes (no-op
// unless this browser has a live push subscription).
function syncPush() {
  if (pushActive.value) push.syncAlerts(alertsPayload())
  else void push.dropMovedDevice()
}

function openEdit(entry: any) {
  activeUrl.value = entry.url_name
  sheetOpen.value = true
}

function saveAlert(patch: {
  url_name: string
  alertBelow: number | null
  alertAbove: number | null
  alertAtl: boolean
  ownedQty: number
}) {
  const prev = watchlist.value.find((w) => w.url_name === patch.url_name)
  if (!prev) return
  const change = alertChange(prev, patch)
  const saved = updateEntry(patch.url_name, {
    alertBelow: patch.alertBelow,
    alertAbove: patch.alertAbove,
    alertAtl: patch.alertAtl,
    ownedQty: patch.ownedQty,
  })
  if (!saved) {
    saveFailed.value = true
    return
  }
  if (!change) return
  trackAlert(change, {
    item_name: prev.item_name,
    has_below: patch.alertBelow != null,
    has_above: patch.alertAbove != null,
    has_atl: patch.alertAtl,
    target: patch.alertBelow ?? patch.alertAbove ?? undefined,
  })
  runAlertCheck()
  syncPush()
}

function removeItem(urlName: string, source: 'card' | 'sheet' = 'card') {
  const entry = watchlist.value.find((w) => w.url_name === urlName)
  if (!entry || !removeFromWatchlist(urlName)) {
    saveFailed.value = true
    return
  }
  syncPush()
  trackWatchlist('remove', entry.item_name, { source })
  if (hasAlert(entry)) trackAlert('delete', { source, item_name: entry.item_name })
}
// The card's ✕ and the sheet's Remove land on the same handler; the sheet passes
// its own source so the funnel can tell the two surfaces apart.
function removeFromSheet(urlName: string) {
  removeItem(urlName, 'sheet')
}

// checkAlerts() fires the browser Notification and flips the entry's notified*
// flag itself, returning nothing — diffing those flags across the call is the
// only way to observe a REAL fire, and it de-dupes for free: the flag stays set,
// so the 60s poll (or a burst of live ticks) cannot re-emit the same alert.
const NOTIFIED_FLAGS = [
  ['below', 'notifiedBelow'],
  ['above', 'notifiedAbove'],
  ['atl', 'notifiedAtl'],
] as const
function notifiedKeys(): Set<string> {
  const keys = new Set<string>()
  for (const w of getWatchlist()) {
    for (const [dir, flag] of NOTIFIED_FLAGS) if (w[flag]) keys.add(`${w.url_name}|${dir}`)
  }
  return keys
}
function trackFiredAlerts(before: Set<string>) {
  for (const w of getWatchlist()) {
    for (const [dir, flag] of NOTIFIED_FLAGS) {
      if (!w[flag] || before.has(`${w.url_name}|${dir}`)) continue
      trackAlert('fire', { direction: dir, item_name: w.item_name })
    }
  }
}

function runAlertCheck() {
  if (pushActive.value) return // server owns delivery
  const before = notifiedKeys()
  checkAlerts(allItems.value, analyticsByUrl.value)
  trackFiredAlerts(before)
}
// Overlay live sell prices onto a shallow copy of the catalog, then run the same
// client-side check (never mutate the Pinia getter objects).
function runLiveAlertCheck() {
  if (pushActive.value) return // server owns delivery
  if (notificationPermission.value !== 'granted') return
  const overlaid = watchlist.value.map((w) => {
    const it = itemsByUrlName.value[w.url_name] || { url_name: w.url_name, item_name: w.item_name }
    const sell = livePrices.value[w.url_name]
    return sell != null ? { ...it, market: { ...(it.market || {}), sell } } : it
  })
  const before = notifiedKeys()
  checkAlerts(overlaid, analyticsByUrl.value)
  trackFiredAlerts(before)
}
// Subscribe every watched item to the live feed; fire checkAlerts immediately on each
// push instead of waiting up to 60s. Re-runs whenever the watchlist changes.
function subscribeWatchlistLive() {
  const urls = new Set(watchlist.value.map((w) => w.url_name))
  for (const [url, off] of liveUnsubs) {
    if (!urls.has(url)) {
      off()
      liveUnsubs.delete(url)
      delete livePrices.value[url]
    }
  }
  for (const url of urls) {
    if (liveUnsubs.has(url)) continue
    const off = subscribeLive(url, (u: LiveUpdate) => {
      livePrices.value[u.url_name] = u.book.bestSell
      runLiveAlertCheck()
    })
    liveUnsubs.set(url, off)
  }
}
async function enableAlerts() {
  // Prefer real background push (fires with the tab closed).
  const res = await push.subscribe(alertsPayload())
  // One push_* event per outcome, with the raw SubscribeResult kept as a param so
  // 'disabled' (no server VAPID) stays distinguishable from a real 'error'.
  trackPush(res === 'subscribed' ? 'subscribe' : res === 'denied' ? 'denied' : 'error', { result: res })
  if (res === 'subscribed') {
    pushActive.value = true
    notificationPermission.value = 'granted'
    if (alertInterval) {
      clearInterval(alertInterval)
      alertInterval = null
    }
    return
  }
  if (res === 'denied') {
    notificationPermission.value = 'denied'
    return
  }
  // 'disabled' (server has no VAPID) / 'unsupported' / 'error' → fall back to the
  // original client-side notifications (only while this tab is open).
  const result = await requestNotificationPermission()
  notificationPermission.value = result
  if (result === 'granted') {
    runAlertCheck()
    if (!alertInterval) {
      alertInterval = setInterval(() => runAlertCheck(), 60000)
    }
  }
}

onMounted(async () => {
  // repo convention: kill the global loading spinner or it spins forever
  document.getElementById('spinner-wrapper')?.style.setProperty('display', 'none')
  refresh()
  // Re-read whenever the shared watchlist storage is written from anywhere else
  // (the sign-in merge, an /account import or reset, a cloud sync landing).
  offSectionWrite = onSectionWrite((section) => {
    if (section === 'watchlist') refresh()
  })
  if (typeof window !== 'undefined' && 'Notification' in window) {
    notificationPermission.value = Notification.permission
  } else {
    notificationPermission.value = 'unsupported'
  }

  // Resolve the saved item before push setup. A service worker may never
  // become ready (e.g. in private browsing). Never auto-run a tour over it.
  const deep = route.query.alert
  const slug = Array.isArray(deep) ? deep[0] : deep
  if (slug) {
    const openTarget = () => {
      const entry = enrichedWatchlist.value.find((e) => e.url_name === slug)
      trackAction('alert_deeplink', { found: !!entry })
      if (entry) openEdit(entry)
    }
    if (allItems.value.length) openTarget()
    else watch(() => allItems.value.length > 0, openTarget, { once: true })
  } else if (!watchlist.value.length) {
    maybeAutoStart()
  }

  // If this browser already has a live push subscription, the server delivers
  // alerts (even tab-closed): mark push active and re-sync the current list.
  await push.refreshState()
  if (disposed) return
  if (push.subscribed.value && push.serverEnabled.value) {
    pushActive.value = true
    notificationPermission.value = 'granted'
    push.syncAlerts(alertsPayload())
  } else if (notificationPermission.value === 'granted') {
    // Foreground fallback (no push): re-check while the tab stays open.
    runAlertCheck()
    alertInterval = setInterval(() => runAlertCheck(), 60000)
  }
})
onBeforeUnmount(() => {
  disposed = true
  if (offSectionWrite) offSectionWrite()
  if (alertInterval) clearInterval(alertInterval)
  for (const [, off] of liveUnsubs) off()
  liveUnsubs.clear()
})
</script>

<style scoped>
.pf-add .an-refine__lbl { font-weight: 500; }
.pf-add .an-cats { margin-top: 0; }
.pf-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px 16px;
  margin-top: 16px;
}
.pf-list { padding: 20px 30px 30px; }
@media (max-width: 600px) {
  .pf-list { padding: 16px 16px 24px; }
}
</style>

<template>
  <div class="mt-md-4">
    <div class="my-4">
      <h1 class="visually-hidden">{{ t('home.h1') }}</h1>
      <nav class="market-shortcuts" :aria-label="t('nav.heading')">
        <NuxtLink
          v-for="link in shortcuts"
          :key="link.to"
          no-prefetch
          :to="localePath(link.to)"
          @click="trackAction('home_shortcut', { target_route: link.to })"
        >
          <v-icon size="20" aria-hidden="true">{{ link.icon }}</v-icon>
          {{ t(link.label) }}
        </NuxtLink>
      </nav>
      <!-- Keep the same table through hydration. CSS selects the visible
           header and lays out cards without guessing the viewport on the server. -->
      <section class="market-board" :aria-label="t('home.h1')">
        <v-data-table
          hide-default-header
          :mobile="false"
          :cell-props="marketCellProps"
          show-select
          return-object
          item-value="url_name"
          v-model="selectedItems"
          v-model:expanded="expandedRows"
          :multi-sort="multiSort"
          v-model:sort-by="sortBy"
          :row-props="rowProps"
          :headers="headers"
          :items="all_items"
          :items-per-page="50"
          :items-per-page-options="[10, 20, 30, 40, 50]"
          class="elevation-1 money_table"
          @update:page="onPageUpdate"
          @update:sort-by="onSortBy"
        >
          <template #thead>
            <thead>
              <VDataTableHeaders :multi-sort="multiSort" select-all-label="home.a11y.selectAll" />
              <!-- Stacked cells share one column, including the sort control. -->
              <VDataTableHeaders mobile :header-props="{ colspan: 1 }" :multi-sort="multiSort" select-all-label="home.a11y.selectAll" />
            </thead>
          </template>
          <template #item.data-table-select="{ internalItem, isSelected, toggleSelect }">
            <v-checkbox-btn
              :model-value="isSelected(internalItem)"
              :aria-label="t('home.a11y.selectRow')"
              @update:model-value="toggleSelect(internalItem)"
            />
          </template>
          <template #top>
            <div>
              <div
                v-show="hasScroll"
                id="wrapper2"
                ref="wrapper2"
                class="scroll-style-1"
              >
                <div
                  id="div2"
                  :style="{ width: scrollWidth }"
                  class="width-scroll"
                ></div>
              </div>
            </div>
            <v-theme-provider theme="dark" with-background>
              <div class="filter-container pa-3 text-white">
                <form id="form_warframe" class="market-search" @submit.prevent="onFilterSubmit">
                  <v-combobox
                    v-model="search"
                    :label="t('home.filters.search')"
                    class="market-search__query"
                    :items="suggestions"
                    prepend-inner-icon="mdi-magnify"
                    hide-details
                    variant="outlined"
                    :clearable="!!search"
                    density="compact"
                  />
                  <v-btn type="submit" color="primary">{{ t('home.filters.search') }}</v-btn>
                  <v-btn
                    variant="tonal"
                    icon="mdi-restore"
                    :title="t('home.a11y.resetFilters')"
                    :aria-label="t('home.a11y.resetFilters')"
                    @click="reset"
                  />
                </form>
                <div class="market-filters">
                  <v-select
                    v-model="selection"
                    :label="t('home.filters.select')"
                    :items="selectionOptions"
                    hide-details
                    density="compact"
                    @update:model-value="trackFilter('category', $event)"
                  />
                  <v-text-field
                    v-model="min_volume"
                    type="number"
                    min="0"
                    :label="t('home.filters.minVolume')"
                    hide-details
                    density="compact"
                  />
                  <v-btn
                    class="watch-filter"
                    :disabled="!watchedCount"
                    :variant="watchedOnly ? 'flat' : 'tonal'"
                    :aria-pressed="watchedOnly"
                    :aria-label="t('portfolio.watching', { n: watchedCount })"
                    :title="t('portfolio.watching', { n: watchedCount })"
                    :prepend-icon="watchedOnly ? 'mdi-star' : 'mdi-star-outline'"
                    color="#e7cf95"
                    @click="toggleWatched"
                  >
                    <span class="d-none d-sm-inline">{{ t('portfolio.watching', { n: watchedCount }) }}</span>
                    <span class="d-sm-none">{{ watchedCount }}</span>
                  </v-btn>
                </div>

                <!-- Advanced Filters Section -->
                <v-expansion-panels class="mt-2 mb-2" flat @update:model-value="onAdvancedToggle">
                  <v-expansion-panel>
                    <v-expansion-panel-title>
                      {{ t('home.advanced.title') }}
                    </v-expansion-panel-title>
                    <v-expansion-panel-text>
                      <v-row density="compact">
                        <v-col cols="12" md="4">
                          <v-autocomplete
                            v-model="includedTags"
                            :items="availableTags"
                            item-title="text"
                            item-value="value"
                            :label="t('home.advanced.includeTags')"
                            multiple
                            chips
                            closable-chips
                            density="compact"
                            hide-details
                            @update:model-value="trackFilter('include_tags', $event?.length ?? 0)"
                          ></v-autocomplete>
                        </v-col>
                        <v-col cols="12" md="2">
                          <v-radio-group v-model="tagLogic" inline density="compact" hide-details class="mt-0">
                            <v-radio :label="t('home.advanced.and')" value="AND"></v-radio>
                            <v-radio :label="t('home.advanced.or')" value="OR"></v-radio>
                          </v-radio-group>
                        </v-col>
                        <v-col cols="12" md="4">
                          <v-autocomplete
                            v-model="excludedTags"
                            :items="availableTags"
                            item-title="text"
                            item-value="value"
                            :label="t('home.advanced.excludeTags')"
                            multiple
                            chips
                            closable-chips
                            density="compact"
                            hide-details
                            @update:model-value="trackFilter('exclude_tags', $event?.length ?? 0)"
                          ></v-autocomplete>
                        </v-col>
                        <v-col cols="12" md="2" class="d-flex align-center justify-end">
                          <v-btn
                            size="small"
                            color="error"
                            @click="clearTags"
                            :disabled="includedTags.length === 0 && excludedTags.length === 0"
                          >
                            {{ t('home.advanced.clearTags') }}
                          </v-btn>
                        </v-col>
                      </v-row>
                      <div class="d-flex flex-wrap">
                        <v-checkbox v-model="avgPrice" :label="t('home.options.avgPrices')" class="mr-4" hide-details />
                        <v-checkbox v-model="multiSort" :label="t('home.options.multiSort')" hide-details />
                      </div>
                    </v-expansion-panel-text>
                  </v-expansion-panel>
                </v-expansion-panels>

                <!-- Comparison Action -->
                <div v-if="selectedItems.length > 0" class="d-flex align-center my-2 pa-2 bg-blue-darken-4 rounded">
                  <span class="text-white mr-4">{{ t('home.compare.selected', { n: selectedItems.length }, selectedItems.length) }}</span>
                  <v-btn size="small" color="white" @click="openCompare">
                    {{ t('home.compare.compareBtn') }}
                  </v-btn>
                  <v-btn icon size="small" variant="text" color="white" class="ml-2" :aria-label="t('home.a11y.clearSelection')" @click="clearSelection">
                    <v-icon>mdi-close</v-icon>
                  </v-btn>
                </div>

              </div>
            </v-theme-provider>
          </template>
          <template #no-data>
            <div class="py-5">
              <p role="status" class="mb-2">{{ t('portfolio.noMatches') }}</p>
              <v-btn variant="tonal" prepend-icon="mdi-restore" @click="reset">
                {{ t('home.a11y.resetFilters') }}
              </v-btn>
            </div>
          </template>
          <template #expanded-row="{ columns, item }">
            <tr class="rank-detail-row">
              <td :colspan="columns.length">
                <div class="rank-detail" :data-rank-item="item.url_name">
                  <div v-if="rankLoading[item.url_name]" class="rank-detail__state">
                    <v-progress-circular indeterminate size="22" width="2" color="primary" />
                    {{ isAyatanItem(item) ? `${t('home.ranks.pricesByStars')}…` : t('home.ranks.loading') }}
                  </div>
                  <div v-else-if="rankErrors[item.url_name]" class="rank-detail__state rank-detail__state--error">
                    {{ t(isAyatanItem(item) ? 'home.ranks.errorStars' : 'home.ranks.error') }}
                    <v-btn size="small" variant="text" color="primary" @click="loadRankPrices(item, true)">
                      {{ t('home.ranks.retry') }}
                    </v-btn>
                  </div>
                  <v-data-table
                    v-else-if="!isAyatanItem(item) && visiblePriceRows(rankPrices[item.url_name]?.ranks).length"
                    class="rank-grid"
                    theme="dark"
                    density="compact"
                    mobile-breakpoint="sm"
                    hide-default-footer
                    :headers="rankHeaders"
                    :items="visiblePriceRows(rankPrices[item.url_name]?.ranks)"
                    :items-per-page="-1"
                    item-value="rank"
                  >
                    <template #item.rank="{ item: rank }">
                      <span class="rank-badge">{{ rank.rank }}</span>
                    </template>
                    <template #item.bid="{ item: rank }">
                      {{ rank.bid ? fixPrice(rank.bid) : '—' }}
                    </template>
                    <template #item.ask="{ item: rank }">
                      {{ rank.ask ? fixPrice(rank.ask) : '—' }}
                    </template>
                    <template #item.avg_price="{ item: rank }">
                      {{ rank.avg_price ? fixPrice(rank.avg_price) : '—' }}
                    </template>
                    <template #item.volume="{ item: rank }">
                      {{ rank.volume || '—' }}
                    </template>
                  </v-data-table>
                  <v-data-table
                    v-else-if="isAyatanItem(item) && visiblePriceRows(ayatanPrices[item.url_name]?.variants).length"
                    class="rank-grid"
                    theme="dark"
                    density="compact"
                    mobile-breakpoint="sm"
                    hide-default-footer
                    :headers="ayatanHeaders"
                    :items="visiblePriceRows(ayatanPrices[item.url_name]?.variants)"
                    :items-per-page="-1"
                    item-value="key"
                  >
                    <template #item.amberStars="{ item: variant }">
                      <span class="rank-badge rank-badge--amber">{{ variant.amberStars }}</span>
                    </template>
                    <template #item.cyanStars="{ item: variant }">
                      <span class="rank-badge rank-badge--cyan">{{ variant.cyanStars }}</span>
                    </template>
                    <template #item.bid="{ item: variant }">
                      {{ variant.bid ? fixPrice(variant.bid) : '—' }}
                    </template>
                    <template #item.ask="{ item: variant }">
                      {{ variant.ask ? fixPrice(variant.ask) : '—' }}
                    </template>
                    <template #item.avg_price="{ item: variant }">
                      {{ variant.avg_price ? fixPrice(variant.avg_price) : '—' }}
                    </template>
                    <template #item.volume="{ item: variant }">
                      {{ variant.volume || '—' }}
                    </template>
                  </v-data-table>
                  <div v-else class="rank-detail__state">
                    {{ isAyatanItem(item) ? t('home.ranks.pricesByStars') : t('home.ranks.pending') }}
                  </div>
                </div>
              </td>
            </tr>
          </template>
          <template #item.item_name="{ item, index }">
            <div class="d-flex justify-start align-center py-3">
              <img
                class="mr-3"
                width="50"
                height="50"
                loading="lazy"
                style="object-fit: contain"
                :alt="localItemName(item)"
                :src="'https://warframe.market/static/assets/' + item.thumb"
              />
              <div>
                <span class="item-name-line">
                  <a
                    class="no_link"
                    target="_blank"
                    :href="'https://warframe.market/items/' + item.url_name"
                    @click="onMarketLink(item, index)"
                  >{{ localItemName(item) }}</a>
                  <v-btn
                    v-if="isRankableItem(item)"
                    class="rank-toggle"
                    size="x-small"
                    variant="text"
                    color="primary"
                    :aria-expanded="isRankExpanded(item)"
                    :aria-label="rankToggleAria(item)"
                    @click.stop="toggleRankRow(item)"
                  >
                    <v-icon size="small">{{ isRankExpanded(item) ? 'mdi-chevron-up' : 'mdi-chevron-down' }}</v-icon>
                    <span class="rank-toggle__label">{{ rankToggleText(item) }}</span>
                  </v-btn>
                </span>
                <div class="item-actions">
                  <MarketWatchButton :url-name="item.url_name" :item-name="item.item_name" source="home" />
                  <v-btn
                    v-if="item.item_name.endsWith(' Set')"
                    size="small"
                    color="primary"
                    :to="localePath('/set/' + item.url_name)"
                    @click="trackAction('set_page_nav', { item_name: item.item_name })"
                    >{{ t('nav.items.setVsParts') }}</v-btn
                  >
                  <v-btn
                    v-if="item.tags.includes('relic')"
                    size="small"
                    color="primary"
                    :to="localePath('/relic/' + item.url_name)"
                    @click="trackAction('relic_page_nav', { item_name: item.item_name })"
                    >{{ t('home.row.relicCalculator') }}</v-btn
                  >
                </div>
              </div>
            </div>
          </template>
          <template #item.thumb="{ item }"> </template>
          <!-- Live buy/sell open the order-book dialog (5 best buyers/sellers +
               whisper). Clicking the number shows the depth behind it. -->
          <template #item.market.buy="{ item }">
            <button type="button" class="price-open" :aria-label="t('components.orderBook.openBuyAria', { price: fixPrice(item.market.buy) })" @click.stop="openOrderBook(item)">
              {{ fixPrice(item.market.buy) }}
              <v-icon size="x-small" color="primary">mdi-book-open-variant</v-icon>
            </button>
          </template>
          <template #item.market.sell="{ item }">
            <button type="button" class="price-open" :aria-label="t('components.orderBook.openSellAria', { price: fixPrice(item.market.sell) })" @click.stop="openOrderBook(item)">
              {{ fixPrice(item.market.sell) }}
              <v-icon size="x-small" color="primary">mdi-book-open-variant</v-icon>
            </button>
          </template>
          <template #item.market.buyAvg="{ item }">
            <button type="button" class="price-open" :aria-label="t('components.orderBook.openBuyAria', { price: fixPrice(item.market.buyAvg) })" @click.stop="openOrderBook(item)">
              {{ fixPrice(item.market.buyAvg) }}
              <v-icon size="x-small" color="primary">mdi-book-open-variant</v-icon>
            </button>
          </template>
          <template #item.market.sellAvg="{ item }">
            <button type="button" class="price-open" :aria-label="t('components.orderBook.openSellAria', { price: fixPrice(item.market.sellAvg) })" @click.stop="openOrderBook(item)">
              {{ fixPrice(item.market.sellAvg) }}
              <v-icon size="x-small" color="primary">mdi-book-open-variant</v-icon>
            </button>
          </template>
          <!-- New Column Template -->
          <template #item.market.avg_price="{ item }">
             {{ fixPrice(item.market.avg_price) }}
          </template>
          <template #item.market.last_completed="{ item }">
            <LastTransactionCell
              :last-completed="item.market.last_completed"
              :show-icon="true"
              @click="openTransactionDetails(item)"
            />
          </template>
          <template #item.priceUpdate="{ item }">
            {{ fixDate(item.priceUpdate) }}
          </template>
          <template #item.tags="{ item }">
            <div class="d-flex flex-wrap tag-cell">
              <v-chip
                v-for="(tag, index) in item.tags"
                :key="index"
                size="small"
                @click.stop="addTagToFilter(tag)"
                style="cursor: pointer"
                :color="includedTags.includes(tag) ? 'primary' : undefined"
              >
                {{ formatTag(tag) }}
              </v-chip>
            </div>
          </template>
          <template #item.drops="{ item }">
            <v-btn
              size="small"
              variant="text"
              color="primary"
              class="px-2"
              @click="openDrops(item)"
            >
              {{ t('col_drops') }}
            </v-btn>
          </template>
        </v-data-table>
      </section>

      <!-- Comparison Dialog -->
      <ItemComparison
        v-model="compareDialog"
        :items="selectedItems"
        :headers="headers"
      />

      <!-- Drop Locations Dialog -->
      <DropLocationsDialog
        v-model="dropDialog"
        :item-name="dropItemName"
        :thumb="dropThumb"
      />

      <!-- Order-book dialog: 5 best buyers/sellers + trade-whisper buttons -->
      <OrderBookDialog v-model="orderBookDialog" :item="orderBookItem" />

      <!-- Transaction Details Dialog -->
      <v-dialog v-model="transactionDialog" max-width="500">
        <v-card v-if="selectedTransactionItem">
          <v-card-title class="text-h6 bg-grey-lighten-2">
            {{ t('home.txDialog.title') }}
          </v-card-title>
          <v-card-text class="pt-4">
            <h3 class="mb-2">{{ localItemName(selectedTransactionItem) }}</h3>
            <PriceHistoryChart
              class="mb-4"
              :points="priceHistoryPoints"
              :trend="priceHistoryTrend"
            />
            <TradeMessageButtons
              class="mb-4"
              :item-name="selectedTransactionItem.item_name"
              :sell-price="selectedTransactionItem.market.sell"
              :buy-price="selectedTransactionItem.market.buy"
            />
            <div v-if="selectedTransactionItem.market.last_completed">
               <v-table density="compact">
                 <template #default>
                   <tbody>
                     <tr>
                       <td><strong>{{ t('home.txDialog.date') }}</strong></td>
                       <td>{{ new Date(selectedTransactionItem.market.last_completed.datetime).toLocaleString() }}</td>
                     </tr>
                     <tr>
                       <td><strong>{{ t('home.txDialog.volume') }}</strong></td>
                       <td>{{ selectedTransactionItem.market.last_completed.volume }}</td>
                     </tr>
                     <tr>
                       <td><strong>{{ t('home.txDialog.avgPrice') }}</strong></td>
                       <td>{{ fixPrice(selectedTransactionItem.market.last_completed.avg_price) }}</td>
                     </tr>
                     <tr>
                       <td><strong>{{ t('home.txDialog.minPrice') }}</strong></td>
                       <td>{{ selectedTransactionItem.market.last_completed.min_price }}</td>
                     </tr>
                     <tr>
                       <td><strong>{{ t('home.txDialog.maxPrice') }}</strong></td>
                       <td>{{ selectedTransactionItem.market.last_completed.max_price }}</td>
                     </tr>
                     <tr>
                       <td><strong>{{ t('home.txDialog.openPrice') }}</strong></td>
                       <td>{{ selectedTransactionItem.market.last_completed.open_price }}</td>
                     </tr>
                     <tr>
                       <td><strong>{{ t('home.txDialog.closedPrice') }}</strong></td>
                       <td>{{ selectedTransactionItem.market.last_completed.closed_price }}</td>
                     </tr>
                   </tbody>
                 </template>
               </v-table>
            </div>
          </v-card-text>
          <v-card-actions>
            <v-spacer></v-spacer>
            <v-btn color="primary" variant="text" @click="transactionDialog = false">{{ t('cerrar') }}</v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>

      <div class="px-0 pt-3">
        <div>
          <div
            class="d-flex flex-wrap align-center top_container justify-space-between mb-md-4"
          >
            <div
              class="my-3 mb-0 md-md-3 bg-grey-darken-3 pa-3 px-lg-5 text-subtitle-1 d-flex align-center flex-wrap donation_container"
            >
              <div class="d-flex mt-2 align-center">
                <div class="text-white mr-3">{{ t('relic_help_donate') }}</div>
                <a
                  target="_blank"
                  :aria-label="t('home.donate.paypalAria')"
                  class="text-white d-flex mr-4 align-center justify-content-left donation_logo"
                  href="https://ko-fi.com/cambio_uruguay"
                >
                  <picture>
                    <source srcset="/img/paypal_icon.webp" type="image/webp" />
                    <img src="/img/paypal_icon.png" alt="PayPal" width="50" height="50" class="donation_icon" />
                  </picture>
                </a>
                <a
                  :aria-label="t('home.donate.mercadopagoAria')"
                  class="text-white d-flex align-center justify-content-left donation_logo"
                  target="_blank"
                  href="https://mpago.la/19j46vX"
                >
                  <picture>
                    <source srcset="/img/mercadopago_icon.webp" type="image/webp" />
                    <img src="/img/mercadopago_icon.png" alt="Mercado Pago" width="50" height="50" class="donation_icon" />
                  </picture>
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Community signal: Reddit feedback banner (Orokin voidglass, reddit-accented) -->
    <div class="rd-banner an">
      <span class="rd-banner__node" aria-hidden="true">
        <v-icon size="16" class="rd-banner__node-icon">mdi-reddit</v-icon>
      </span>
      <div class="rd-banner__text">
        <div class="rd-banner__eyebrow">r/Warframe</div>
        <h2 class="rd-banner__title">{{ t('home.feedback.title') }}</h2>
        <div class="rd-banner__sub">{{ t('home.feedback.body') }}</div>
      </div>
      <v-btn
        class="rd-banner__cta"
        variant="flat"
        :href="redditThreadUrl"
        target="_blank"
        rel="noopener noreferrer"
        append-icon="mdi-arrow-right"
        @click="trackAction('reddit_banner_click', { source: 'home' })"
      >
        {{ t('home.feedback.join') }}
      </v-btn>
    </div>

    <!-- Open Source Project Information -->
    <v-card class="mt-4 mb-3" color="#2c2c54">
      <v-card-text class="text-center">
        <div class="d-flex align-center justify-center mb-3">
          <v-icon size="large" class="mr-3" color="white">mdi-open-source-initiative</v-icon>
          <h2 class="text-h6">{{ t('open_source_project') }}</h2>
        </div>
        <p class="mb-3">{{ t('github_description') }}</p>
        <div class="d-flex flex-wrap justify-center gap-2">
          <GitHubButton :text="t('view_source_code')" />
          <v-btn
            color="amber-darken-1"
            variant="flat"
            href="https://github.com/eduair94/warframe"
            target="_blank"
            rel="noopener noreferrer"
            @click="trackAction('star_github_click', { source: 'home_oss_card' })"
          >
            <v-icon start>mdi-star</v-icon>
            {{ t('star_on_github') }}
          </v-btn>
        </div>
      </v-card-text>
    </v-card>

    <v-alert class="an-disclaimer mt-3 mt-md-4 mb-0 mb-md-3" type="info" density="compact">
      {{ t('disclaimer') }}
    </v-alert>
  </div>
</template>

<script setup lang="ts">
import { fetchMarketData } from '~/utils/market-fetch'
import { formatRelativeTime, parseRecordedTimestamp } from '~/utils/relative-time'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useGoTo } from 'vuetify'
import { VDataTableHeaders } from 'vuetify/components'
import type { OrderBook } from '~/composables/useOrderBook'


const base = useApiBase()
const { t, locale } = useI18n()
const marketClock = useState<number>('market-freshness-clock', () => Date.now())
const localePath = useLocalePath()
const { localItemName } = useLocalizedName()
const goTo = useGoTo()
const { trackAction, trackDialog, trackFilter, trackMarketOpen, trackSearch, trackSort } = useAnalytics()

const items = useItemsStore()
const allItems = computed<any[]>(() => items.allItems)
const { watchlist } = useUserData()
const watchedCount = computed(() => Object.keys(watchlist.value).length)
const watchedOnly = ref(false)
const suggestions = computed(() => allItems.value.map((item) => localItemName(item)))
const shortcuts = [
  { to: '/comparison', label: 'nav.items.setVsParts', icon: 'mdi-scale-balance' },
  { to: '/relics-value', label: 'nav.items.relicValue', icon: 'mdi-diamond-stone' },
  { to: '/guides', label: 'nav.items.knowledgeCenter', icon: 'mdi-book-open-page-variant' },
  { to: '/portfolio', label: 'account.links.alerts', icon: 'mdi-bell-outline' },
]

// Live community-feedback thread linked from the reddit banner below.
const redditThreadUrl =
  'https://www.reddit.com/r/Warframe/comments/1uuu7gj/built_a_free_opensource_market_analytics_tool_to/'

const route = useRoute()
const all_items = ref<any[]>([])
const min_volume = ref(0)
// Deep-linkable search (?q=…): powers the WebSite SearchAction / sitelinks
// searchbox declared in app.vue and lets any /?q=ash+prime link land pre-filtered.
const search = ref<string | null>(typeof route.query.q === 'string' ? route.query.q : '')
const avgPrice = ref(false)
const selection = ref('All')
const hasScroll = ref(false)
const scrollWidth = ref<string | number>(0)
const includedTags = ref<string[]>([])
const excludedTags = ref<string[]>([])
const tagLogic = ref('AND')
const selectedItems = ref<any[]>([])
const expandedRows = ref<any[]>([])
const rankPrices = ref<Record<string, NonNullable<OrderBook['rankPrices']>>>({})
const ayatanPrices = ref<Record<string, NonNullable<OrderBook['ayatanPrices']>>>({})
const rankLoading = ref<Record<string, boolean>>({})
const rankErrors = ref<Record<string, boolean>>({})
const rankLoaded = ref<Record<string, boolean>>({})
const compareDialog = ref(false)
// Vuetify 3 merges sort-by + sort-desc into ONE model of { key, order } objects.
const sortBy = ref<{ key: string; order: 'asc' | 'desc' }[]>([
  { key: 'market.volume', order: 'desc' },
])
const multiSort = ref(false)
const transactionDialog = ref(false)
const selectedTransactionItem = ref<any>(null)
const priceHistoryPoints = ref<any[]>([])
const priceHistoryTrend = ref<any>(null)
const priceHistoryLoading = ref(false)

// Drop-locations dialog (Star Chart drops) — replaces the old plain external link.
const dropDialog = ref(false)
const dropItemName = ref('')
const dropThumb = ref('')

// Order-book dialog (best buyers/sellers + whisper), opened from a price cell.
const orderBookDialog = ref(false)
const orderBookItem = ref<any>(null)

// template ref (was this.$refs.wrapper2)
const wrapper2 = ref<HTMLElement | null>(null)

// Nav-leak guards: without these, ~a minute of client-side navigation stacked
// dozens of retained page components (resize + beforeinstallprompt listeners)
// and froze the tab.
let destroyed = false
let scrollRetries = 0
let resizeAdded = false
let scrollSync: { wrapper1: any; w2: any; wp1: any; wp2: any } | null = null

const availableTags = computed(() => {
  const tags = new Set<string>()
  allItems.value.forEach((item: any) => {
    if (item.tags) item.tags.forEach((tag: string) => tags.add(tag))
  })
  // item-title reads `text`, item-value matches `value`
  return Array.from(tags)
    .sort()
    .map((tag) => ({
      text: formatTag(tag),
      value: tag,
    }))
})

// Category filter options. The `value` stays the English key `filterSelect`
// switches on; only the displayed `title` is localized.
const selectionKeys = ['All', 'Warframe', 'Arcane', 'Weapon', 'Sentinel', 'Imprint', 'Mod', 'Relic']
const selectionOptions = computed(() =>
  selectionKeys.map((k) => ({ title: t('home.filters.categories.' + k), value: k })),
)

const headers = computed(() => {
  const toReturn: any[] = [
    { title: t('col_name'), key: 'item_name', width: 'auto' },
    { title: t('home.headers.buyLive'), key: 'market.buy', width: 'auto' },
    { title: t('home.headers.sellLive'), key: 'market.sell', width: 'auto' },
    { title: t('home.headers.avgSold'), key: 'market.avg_price', width: 'auto' },
    {
      title: t('home.headers.latestTrades'),
      key: 'market.last_completed',
      width: 'auto',
      sort: (a: any, b: any) => {
        const priceA = a ? a.avg_price : -1
        const priceB = b ? b.avg_price : -1
        return priceA - priceB
      },
    },
    { title: t('col_diff'), key: 'market.diff', width: 'auto' },
    { title: t('col_volume'), key: 'market.volume', width: 'auto' },
    { title: t('col_tags'), key: 'tags' },
    { title: t('home.headers.updated'), key: 'priceUpdate' },
    { title: t('col_drops'), key: 'drops' },
  ]
  if (avgPrice.value) {
    toReturn[1] = { title: t('home.headers.buyAvg'), key: 'market.buyAvg', width: 'auto' }
    toReturn[2] = { title: t('home.headers.sellAvg'), key: 'market.sellAvg', width: 'auto' }
  }
  return toReturn
})

const rankHeaders = computed(() => [
  { title: t('home.ranks.rank'), key: 'rank', align: 'start' as const },
  { title: t('home.headers.buyLive'), key: 'bid', align: 'end' as const },
  { title: t('home.headers.sellLive'), key: 'ask', align: 'end' as const },
  { title: t('home.headers.avgSold'), key: 'avg_price', align: 'end' as const },
  { title: t('col_volume'), key: 'volume', align: 'end' as const },
])

const ayatanHeaders = computed(() => [
  { title: t('home.ranks.amberStars'), key: 'amberStars', align: 'start' as const },
  { title: t('home.ranks.cyanStars'), key: 'cyanStars', align: 'start' as const },
  { title: t('home.headers.buyLive'), key: 'bid', align: 'end' as const },
  { title: t('home.headers.sellLive'), key: 'ask', align: 'end' as const },
  { title: t('home.headers.avgSold'), key: 'avg_price', align: 'end' as const },
  { title: t('col_volume'), key: 'volume', align: 'end' as const },
])

// The combobox updates while typing and when a suggestion is picked. Keep
// results current without sending keystrokes to analytics.
watch(search, (_, __, onCleanup) => {
  const timer = setTimeout(filter, 180)
  onCleanup(() => clearTimeout(timer))
})
// Suggestions are recomputed on catalogue refresh and name translation.
watch([selection, min_volume, suggestions], () => filter())
watch(watchlist, () => {
  if (!watchedCount.value) watchedOnly.value = false
  filter()
})
watch(includedTags, () => filter())
watch(excludedTags, () => filter())
watch(tagLogic, () => filter())

watch(avgPrice, (val) => {
  // Keep the active sort keys pointing at whichever Buy/Sell columns
  // `headers` is now emitting, without changing the sort array length.
  sortBy.value = sortBy.value.map((s) => {
    const key = s.key
    let next = key
    if (val) {
      if (key === 'market.buy') next = 'market.buyAvg'
      else if (key === 'market.sell') next = 'market.sellAvg'
    } else {
      if (key === 'market.buyAvg') next = 'market.buy'
      else if (key === 'market.sellAvg') next = 'market.sell'
    }
    return { ...s, key: next }
  })
})

watch(multiSort, (val) => {
  if (!val && sortBy.value.length > 1) {
    sortBy.value = sortBy.value.slice(0, 1)
  }
})

async function openTransactionDetails(item: any) {
  trackDialog('price_history', { item_name: item.item_name })
  selectedTransactionItem.value = item
  transactionDialog.value = true
  priceHistoryPoints.value = []
  priceHistoryTrend.value = null
  if (!item.url_name) return
  priceHistoryLoading.value = true
  try {
    const data: any = await fetchMarketData(`${base}/price_history/${item.url_name}`)
    priceHistoryPoints.value = data.points || []
    priceHistoryTrend.value = data.trend || null
  } catch (e) {
    // Non-fatal: the dialog still shows the existing 48h table below
    priceHistoryPoints.value = []
  } finally {
    priceHistoryLoading.value = false
  }
}

function openDrops(item: any) {
  trackDialog('drop_locations', { item_name: item.item_name })
  dropItemName.value = item.item_name
  dropThumb.value = item.thumb || ''
  dropDialog.value = true
}

// Open the order-book dialog for a row (the dialog fetches /orders itself and
// reports its own open event).
function openOrderBook(item: any) {
  orderBookItem.value = item
  orderBookDialog.value = true
}

function isAyatanItem(item: any): boolean {
  const tags = Array.isArray(item?.tags) ? item.tags : []
  return tags.includes('ayatan_sculpture')
}

function isRankableItem(item: any): boolean {
  return isAyatanItem(item) || Number(item?.maxRank) > 0
}

function visiblePriceRows<T extends { sellCount: number; buyCount: number }>(rows?: T[]): T[] {
  return rows?.filter((row) => row.sellCount > 0 || row.buyCount > 0) ?? []
}

function rankToggleText(item: any): string {
  return t(isAyatanItem(item) ? 'home.ranks.pricesByStars' : 'home.ranks.pricesByRank')
}

function rankToggleAria(item: any): string {
  if (isAyatanItem(item)) return `${rankToggleText(item)}: ${localItemName(item)}`
  return t(isRankExpanded(item) ? 'home.ranks.collapse' : 'home.ranks.expand', { item: localItemName(item) })
}

function isRankExpanded(item: any): boolean {
  return expandedRows.value.some((expandedItem) => expandedItem?.url_name === item?.url_name)
}

async function scrollToRankDetail(key: string) {
  if (!import.meta.client || !window.matchMedia('(max-width: 599px)').matches) return
  await nextTick()
  const detail = [...document.querySelectorAll<HTMLElement>('[data-rank-item]')]
    .find((element) => element.dataset.rankItem === key)
  detail?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function toggleRankRow(item: any) {
  const key = item?.url_name
  if (!key) return
  const expanded = isRankExpanded(item)
  if (expanded) expandedRows.value = expandedRows.value.filter((expandedItem) => expandedItem?.url_name !== key)
  else {
    // The main table uses `return-object`, so Vuetify also expects expanded
    // values to be the original item objects rather than their item-value keys.
    expandedRows.value = [...expandedRows.value, item]
    void loadRankPrices(item)
    void scrollToRankDetail(key)
  }
  trackAction(expanded ? 'rank_prices_collapse' : 'rank_prices_expand', {
    item_name: item.item_name,
    max_rank: item.maxRank,
  })
}

async function loadRankPrices(item: any, force = false) {
  const key = item?.url_name
  if (!key || rankLoading.value[key] || (!force && rankLoaded.value[key])) return
  rankLoading.value[key] = true
  rankErrors.value[key] = false
  try {
    const book = await fetchMarketData<OrderBook>(`${base}/orders/${encodeURIComponent(key)}`)
    if (book.rankPrices) rankPrices.value[key] = book.rankPrices
    if (book.ayatanPrices) ayatanPrices.value[key] = book.ayatanPrices
    rankLoaded.value[key] = true
  } catch {
    rankErrors.value[key] = true
  } finally {
    rankLoading.value[key] = false
  }
}

function fixPrice(price: number) {
  if (!price) return 0
  return Math.round(price * 100) / 100
}

function formatTag(tag: string) {
  if (!tag) return ''
  return tag
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

function fixDate(date: unknown) {
  const timestamp = parseRecordedTimestamp(date, marketClock.value)
  return timestamp === null ? '—' : formatRelativeTime(timestamp, marketClock.value, locale.value)
}

function addTagToFilter(tag: string) {
  const wasIncluded = includedTags.value.includes(tag)
  if (wasIncluded) {
    includedTags.value = includedTags.value.filter((tt) => tt !== tag)
  } else {
    includedTags.value.push(tag)
  }
  trackFilter('tag_chip', tag, { action: wasIncluded ? 'remove' : 'add' })
  filter()
}

function clearTags() {
  trackAction('tags_clear', {
    tag_count: includedTags.value.length + excludedTags.value.length,
  })
  includedTags.value = []
  excludedTags.value = []
  tagLogic.value = 'AND'
}

function toggleWatched() {
  watchedOnly.value = !watchedOnly.value
  filter()
  trackFilter('watchlist', watchedOnly.value, { results_count: all_items.value.length })
}

function reset() {
  watchedOnly.value = false
  trackAction('filters_reset')
  selection.value = 'All'
  search.value = ''
  min_volume.value = 0
  includedTags.value = []
  excludedTags.value = []
  tagLogic.value = 'AND'
  selectedItems.value = []
  all_items.value = allItems.value
}

function filterSelect(el: any) {
  const sel = selection.value
  let val = true
  switch (sel) {
    case 'Warframe':
      val =
        el.set === true &&
        el.item_name.includes(' Set') &&
        (el.tags.includes('component') || el.tags.includes('blueprint')) &&
        el.tags.includes('warframe')
      break
    case 'Arcane':
      val = el.tags.includes('arcane_enhancement')
      break
    case 'Weapon':
      val =
        (el.set === true &&
          el.item_name.includes(' Set') &&
          el.tags.includes('weapon')) ||
        (el.tags.includes('weapon') &&
          el.tags.length === 2 &&
          !el.tags.includes('component'))
      break
    case 'Sentinel':
      val = el.tags.includes('sentinel') && el.item_name.includes(' Set')
      break
    case 'Imprint':
      val = el.item_name.includes('Imprint')
      break
    case 'Mod':
      val = el.tags.includes('mod')
      break
    case 'Relic':
      val = el.tags.includes('relic')
      break
    default:
      break
  }
  return val
}

function filter() {
  const term = search.value?.trim().toLowerCase() || ''
  all_items.value = allItems.value.filter((el: any, index) => {
    if (watchedOnly.value && !watchlist.value[el.url_name]) return false
    // Basic filters
    const basicMatch =
      el.market.volume >= min_volume.value &&
      filterSelect(el) &&
      (!term ||
        el.item_name.toLowerCase().includes(term) ||
        suggestions.value[index]?.toLowerCase().includes(term))

    if (!basicMatch) return false

    // Advanced Tag Logic
    const itemTags = el.tags || []

    // Exclude Logic (NOT)
    if (excludedTags.value.length > 0) {
      if (excludedTags.value.some((tag) => itemTags.includes(tag))) return false
    }

    // Include Logic (AND / OR)
    if (includedTags.value.length > 0) {
      if (tagLogic.value === 'AND') {
        if (!includedTags.value.every((tag) => itemTags.includes(tag)))
          return false
      } else {
        if (!includedTags.value.some((tag) => itemTags.includes(tag)))
          return false
      }
    }

    return true
  })
}

// The first page and ?q= links must render the same results on server and client.
if (search.value) filter()
else all_items.value = allItems.value

// Analytics only. filter() itself is also driven by the tag watchers, the chip
// shortcut and the 2-min store refresh, so instrumenting it directly would
// report "filter applied" events the user never triggered — the submit wrapper
// is the only place that maps 1:1 to a deliberate apply.
function onFilterSubmit() {
  filter()
  trackFilter('home_filters', selection.value, {
    min_volume: Number(min_volume.value) || 0,
    tag_count: includedTags.value.length + excludedTags.value.length,
    has_search: !!search.value,
    results_count: all_items.value.length,
  })
  // Report explicit submissions only, never keystrokes or live refreshes.
  if (search.value?.trim()) {
    trackSearch(String(search.value), all_items.value.length, { method: 'submit' })
  }
}

// v-expansion-panels emits the open panel's value, or undefined when it
// collapses again — we only care that the advanced filters were revealed.
function onAdvancedToggle(val: unknown) {
  if (val === undefined || val === null) return
  if (Array.isArray(val) && val.length === 0) return
  trackAction('advanced_filters_open')
}

function openCompare() {
  compareDialog.value = true
  trackDialog('item_compare', { item_count: selectedItems.value.length })
}

function clearSelection() {
  trackAction('compare_clear', { item_count: selectedItems.value.length })
  selectedItems.value = []
}

// Merged with the v-model:sort-by writer by the template compiler, so this
// listener only reports — it never owns the sort state.
function onSortBy(val: any[]) {
  const first = val?.[0]
  trackSort(first?.key ?? 'none', first?.order ? String(first.order) : undefined)
}

function marketCellProps({ column }: { column: { title?: string } }) {
  return column.title ? { 'data-label': column.title } : {}
}

function tableSource() {
  return window.matchMedia('(max-width: 599.98px)').matches ? 'mobile_card' : 'table'
}

function onMarketLink(item: any, index?: number) {
  trackMarketOpen(item.item_name, {
    position: typeof index === 'number' ? index + 1 : undefined,
    source: tableSource(),
  })
}

function row_classes(item: any) {
  if (item.isInterBank) return 'bg-purple-darken-4'
  if (item.condition) return 'bg-grey-darken-3'
  return ''
}

// Vuetify 3 replaces :item-class with :row-props
function rowProps({ item }: { item: any }) {
  return { class: row_classes(item) }
}

// Debounced: paging through a 4k-row table fires update:page on every click,
// and only the page the user settles on is worth an event.
let pageTrackTimer: ReturnType<typeof setTimeout> | null = null

function onPageUpdate(page?: number) {
  goTo('.money_table')
  if (pageTrackTimer) clearTimeout(pageTrackTimer)
  pageTrackTimer = setTimeout(() => {
    trackAction('table_page', { page: typeof page === 'number' ? page : undefined })
  }, 800)
}

// Hide the global loading spinner once mounted (project rule). Bounded retry:
// the #spinner-wrapper element is injected by the (not-yet-wired) LoadingBar
// component; if it never appears we stop after a few ticks instead of looping
// forever (the old Options-API version recursed unbounded).
function finishLoading(attempt = 0) {
  nextTick(() => {
    const el = document.getElementById('spinner-wrapper')
    if (el) el.style.display = 'none'
    else if (attempt < 20) finishLoading(attempt + 1)
  })
}

// Named so onBeforeUnmount can remove it — an anonymous {once:true} resize
// listener re-added on every call piled up retaining destroyed page components.
function onResize() {
  if (!destroyed) setScrollBar()
}

function teardownScroll() {
  if (scrollSync) {
    scrollSync.wrapper1 &&
      scrollSync.wrapper1.removeEventListener('scroll', scrollSync.wp1)
    scrollSync.w2 && scrollSync.w2.removeEventListener('scroll', scrollSync.wp2)
    scrollSync = null
  }
}

function setScrollBar() {
  if (destroyed) return
  // Drop any scroll-sync listeners from a previous run so they can't stack.
  teardownScroll()
  const tableWrapper = document.querySelector(
    '.money_table .v-table__wrapper',
  ) as HTMLElement | null
  if (!tableWrapper) {
    // Retry a bounded number of times if the wrapper isn't ready. The
    // old unbounded nextTick recursion could spin forever on a destroyed page.
    if (++scrollRetries > 40) return
    nextTick(() => {
      if (!destroyed) setScrollBar()
    })
    return
  }
  scrollRetries = 0
  hasScroll.value = tableSource() === 'table' && tableWrapper.scrollWidth > tableWrapper.clientWidth
  if (hasScroll.value) {
    const wrapper1: any = document.querySelector(
      '.money_table .v-table__wrapper',
    )
    const w2: any = wrapper2.value
    if (!w2 || !wrapper1) {
      if (++scrollRetries > 40) return
      nextTick(() => {
        if (!destroyed) setScrollBar()
      })
      return
    }

    const table = document.querySelector('.money_table table') as HTMLElement

    scrollWidth.value = table.clientWidth + 10 + 'px'

    let scrolling = false
    const wp1 = () => {
      if (scrolling) {
        scrolling = false
        return
      }
      scrolling = true
      w2.scrollLeft = wrapper1.scrollLeft
    }

    const wp2 = () => {
      if (scrolling) {
        scrolling = false
        return
      }
      scrolling = true
      wrapper1.scrollLeft = w2.scrollLeft
    }

    wrapper1.addEventListener('scroll', wp1)
    w2.addEventListener('scroll', wp2)
    scrollSync = { wrapper1, w2, wp1, wp2 }
  }

  // ONE persistent resize handler, added once and removed on unmount.
  if (!resizeAdded) {
    resizeAdded = true
    window.addEventListener('resize', onResize)
  }
}

onMounted(() => {
  ;(window as any).startLoading = () => {
    const el = document.getElementById('spinner-wrapper')
    if (el) el.style.display = 'flex'
  }
  ;(window as any).stopLoading = () => {
    const el = document.getElementById('spinner-wrapper')
    if (el) el.style.display = 'none'
  }
  try {
    if (!window.matchMedia('(display-mode: standalone)').matches) {
      ;(window as any).deferredPrompt = null
      // Named handler so onBeforeUnmount can remove it — an anonymous listener
      // re-added on every visit leaked a component per navigation.
      window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt)
    }
  } catch (e) {
    console.error(e)
  }
  finishLoading()
  setScrollBar()
})

function onBeforeInstallPrompt(e: any) {
  ;(window as any).deferredPrompt = e
}

onBeforeUnmount(() => {
  // Remove every window/element listener this page registered — without this,
  // client-side navigation stacked retained page components and froze the tab.
  destroyed = true
  window.removeEventListener('resize', onResize)
  window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt)
  if (pageTrackTimer) clearTimeout(pageTrackTimer)
  teardownScroll()
})
</script>

<style scoped>
/* Only the main price board changes layout here. Expanded rank tables keep
   Vuetify's own headers and responsive behaviour. */
.money_table :deep(> .v-table__wrapper > table > thead > tr:last-child) {
  display: none;
}
@media (max-width: 599.98px) {
  .money_table :deep(> .v-table__wrapper > table > thead > tr:first-child) {
    display: none;
  }
  .money_table :deep(> .v-table__wrapper > table > thead > tr:last-child) {
    display: table-row;
  }
  .money_table :deep(> .v-table__wrapper > table) {
    table-layout: fixed;
  }
  .money_table :deep(> .v-table__wrapper > table > tbody > .v-data-table__tr > td) {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr);
    align-items: center;
    column-gap: 8px;
    height: auto;
    min-height: var(--v-table-row-height);
    text-align: end;
    overflow-wrap: anywhere;
  }
  .money_table :deep(td[data-label])::before {
    content: attr(data-label);
    font-weight: 500;
    text-align: start;
  }
  .money_table :deep(> .v-table__wrapper > table > tbody > .v-data-table__tr > td:first-child) {
    display: flex;
    justify-content: flex-end;
    width: 100% !important;
    max-width: none !important;
  }
  .money_table :deep(> .v-table__wrapper > table > tbody > .v-data-table__tr > td:nth-child(2)) {
    display: block;
    text-align: start;
  }
  .money_table :deep(td[data-label]:nth-child(2))::before { content: none; }
  .money_table :deep(.v-data-table__tr > td:first-child .v-selection-control) { flex-grow: 0; }
  .money_table :deep(.v-chip) { max-width: 100%; }
  .item-name-line, .item-actions { justify-content: flex-start; }
  .tag-cell { justify-content: flex-end; }
  .price-open { justify-self: end; }
}
.market-shortcuts {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  background: #101220;
  border-block: 1px solid rgba(200, 168, 92, 0.35);
}
.market-shortcuts a {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 10px 12px;
  min-height: 50px;
  color: #e7cf95;
  font: 600 1.05rem/1.15 'Rajdhani', sans-serif;
  text-decoration: none;
  overflow-wrap: anywhere;
}
.market-shortcuts a + a { border-left: 1px solid rgba(200, 168, 92, 0.18); }
.market-shortcuts a:hover, .market-shortcuts a:focus-visible { background: #1b2131; color: #35d6d0; }
.market-shortcuts .v-icon { color: #35d6d0; }
@media (max-width: 700px) {
  .market-shortcuts { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .market-shortcuts a { justify-content: flex-start; gap: 7px; font-size: 0.95rem; padding: 7px 10px; }
  .market-shortcuts a:nth-child(3) { border-left: 0; }
  .market-shortcuts a:nth-child(n+3) { border-top: 1px solid rgba(200, 168, 92, 0.18); }
}

/* Reddit community-feedback banner — voidglass card,
   with a reddit-orange signal node so it reads as an outside voice rather
   than a second internal promo. */
.rd-banner {
  display: flex;
  align-items: center;
  gap: 16px;
  margin: 0 0 20px;
  padding: 16px 20px;
  background:
    radial-gradient(120% 140% at 100% 0%, rgba(255, 69, 0, 0.09), transparent 55%),
    linear-gradient(180deg, #14162a 0%, #0e0f1c 100%);
  border: 1px solid rgba(200, 168, 92, 0.28);
  clip-path: polygon(14px 0, 100% 0, 100% calc(100% - 14px), calc(100% - 14px) 100%, 0 100%, 0 14px);
  transition: border-color 0.15s ease;
}
.rd-banner:hover { border-color: rgba(255, 69, 0, 0.5); }
.rd-banner__node {
  display: flex; align-items: center; justify-content: center;
  flex: 0 0 auto; width: 30px; height: 30px;
  background: rgba(255, 69, 0, 0.14);
  border: 1px solid rgba(255, 69, 0, 0.5);
  transform: rotate(45deg);
}
.rd-banner__node-icon { transform: rotate(-45deg); color: #ff4500; }
.rd-banner__text { flex: 1; min-width: 0; }
.rd-banner__eyebrow { font-family: 'Rajdhani', sans-serif; text-transform: uppercase; letter-spacing: 0.18em; font-size: 0.66rem; color: #ff4500; margin-bottom: 3px; }
.rd-banner__title { font-family: 'Cinzel', serif; color: #e7cf95; font-size: 1.05rem; line-height: 1.25; font-weight: 400; margin: 0; }
.rd-banner__sub { color: #b6bcd0; font-size: 0.86rem; margin-top: 4px; line-height: 1.5; }
.rd-banner__cta.v-btn {
  flex: 0 0 auto;
  font-family: 'Rajdhani', sans-serif !important;
  font-weight: 700 !important;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  font-size: 0.82rem !important;
  color: #17130a !important;
  background: #c8a85c !important;
  border-radius: 0 !important;
  box-shadow: none !important;
  clip-path: polygon(8px 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%, 0 8px);
}
.rd-banner__cta.v-btn:hover { background: #e7cf95 !important; }
@media (max-width: 700px) {
  .rd-banner { flex-wrap: wrap; }
  .rd-banner__cta.v-btn { width: 100%; }
}
.donation_icon {
  display: block;
  width: 50px;
  height: 50px;
  object-fit: contain;
}
.filter-container {
  background: #14162a;
  display: grid;
  grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
  gap: 4px 16px;
}
.filter-container > .v-expansion-panels,
.filter-container > .bg-blue-darken-4 { grid-column: 1 / -1; }
.market-search, .market-filters, .item-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.market-search__query { flex: 1 1 0; min-width: 0; }
/* Render the filter even before local storage is available, so restoring
   the watchlist never adds a control or moves the table. */
.market-search > .v-btn, .watch-filter { height: 44px; }
.watch-filter { font-variant-numeric: tabular-nums; }
.watch-filter.v-btn[aria-pressed="true"] { color: #14162a !important; }
.market-search > .v-btn--icon { width: 44px; }
.market-filters > .v-input { flex: 1 1 0; min-width: 0; }
.item-actions { flex-wrap: wrap; gap: 5px; margin-top: 6px; }
@media (max-width: 1150px) {
  .filter-container { grid-template-columns: minmax(0, 1fr); row-gap: 10px; }
}
@media (max-width: 600px) {
  .market-search > .v-btn { padding-inline: 8px; min-width: 44px; }
  .market-search__query :deep(.v-field__prepend-inner) { display: none; }
  .market-filters :deep(.v-field) {
    --v-field-padding-start: 8px;
    --v-field-padding-end: 8px;
  }
  .watch-filter { min-width: 54px; padding-inline: 8px; }
  .filter-container :deep(.v-expansion-panel-title) { min-height: 60px; }
}
.clickable-tag {
  cursor: pointer;
}
/* Clickable buy/sell price → opens the order-book dialog (best buyers/sellers). */
.price-open {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  background: none;
  border: none;
  padding: 0;
  font: inherit;
  color: inherit;
  cursor: pointer;
  font-variant-numeric: tabular-nums;
}
.price-open:hover {
  color: #c8a85c;
  text-decoration: underline;
}
.price-open:focus-visible {
  outline: 2px solid #35d6d0;
  outline-offset: 2px;
}
.tag-cell {
  gap: 4px;
  padding: 4px 0;
}
.item-name-line {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.rank-toggle.v-btn {
  flex: 0 0 auto;
  width: 32px;
  min-width: 32px;
  height: 32px;
  padding: 0;
}
.rank-toggle__label { display: none; }
@media (max-width: 700px) {
  .item-name-line {
    flex-direction: column;
    align-items: flex-end;
    gap: 7px;
  }
  .rank-toggle.v-btn {
    width: auto;
    min-width: 44px;
    min-height: 44px;
    padding: 0 12px;
    border: 1px solid rgba(200, 168, 92, 0.55);
    background: rgba(200, 168, 92, 0.08);
    color: #e7cf95 !important;
    border-radius: 2px;
  }
  .rank-toggle__label {
    display: inline;
    margin-left: 6px;
    font-family: 'Rajdhani', sans-serif;
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    white-space: nowrap;
  }
}
.rank-detail-row td {
  background: #0d0f1b !important;
  padding: 0 !important;
}
.rank-detail {
  padding: 14px 18px 18px;
  scroll-margin-top: 72px;
  border-top: 1px solid rgba(53, 214, 208, 0.18);
  border-bottom: 1px solid rgba(200, 168, 92, 0.2);
}
.rank-detail__state {
  min-height: 54px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: #aeb5c9;
}
.rank-detail__state--error { color: #e0a3a3; }
.rank-grid {
  background: transparent !important;
  font-variant-numeric: tabular-nums;
}
.rank-grid :deep(.v-table__wrapper) { background: transparent; }
.rank-grid :deep(th) {
  background: #14162a !important;
  color: #8f95ab !important;
  font-family: 'Rajdhani', sans-serif;
  font-size: 0.68rem;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.rank-grid :deep(td) {
  background: #0d0f1b !important;
  color: #eef1f8 !important;
  border-color: rgba(255, 255, 255, 0.07) !important;
}
.rank-grid :deep(tbody tr:hover td) { background: rgba(53, 214, 208, 0.035) !important; }
.rank-badge {
  display: inline-grid;
  place-items: center;
  min-width: 30px;
  height: 24px;
  padding: 0 7px;
  color: #e7cf95;
  border: 1px solid rgba(200, 168, 92, 0.38);
  background: rgba(200, 168, 92, 0.06);
}
.rank-badge--amber {
  color: #f2c66d;
  border-color: rgba(242, 198, 109, 0.5);
  background: rgba(242, 198, 109, 0.08);
}
.rank-badge--cyan {
  color: #7ce4e0;
  border-color: rgba(53, 214, 208, 0.45);
  background: rgba(53, 214, 208, 0.08);
}
/* Screen-reader-only H1: keeps the real page heading in the DOM (SEO + a11y)
   without altering the visual layout, which leads with the data table. */
.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
</style>

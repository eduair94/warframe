<template>
  <div class="market-home">
    <div>
      <header class="market-hero">
        <picture class="market-hero__art">
          <source media="(max-width: 720px)" srcset="/img/market-void-sm.avif" type="image/avif" />
          <source media="(max-width: 720px)" srcset="/img/market-void-sm.webp" />
          <source srcset="/img/market-void.avif" type="image/avif" />
          <img src="/img/market-void.webp" width="1984" height="794" fetchpriority="high" alt="" />
        </picture>
        <div class="market-hero__copy">
          <h1>{{ t('home.landing.title') }}</h1>
          <p>{{ t('home.landing.intro') }}</p>
          <form id="form_warframe" role="search" class="market-search" @submit.prevent="onFilterSubmit" @keydown.enter="onSearchEnter">
            <v-combobox
              v-model="search"
              class="market-search__query"
              :aria-label="t('home.landing.placeholder')"
              :placeholder="t('home.landing.placeholder')"
              :items="suggestions"
              :menu-props="marketMenu"
              menu-icon=""
              persistent-placeholder
              prepend-inner-icon="mdi-magnify"
              hide-details
              variant="outlined"
              :clearable="!!search"
              density="compact"
            />
            <v-btn type="submit" variant="flat" class="market-submit" color="primary">
              {{ t('home.filters.search') }}
            </v-btn>
          </form>
          <div v-if="popularSets.length || !allItems.length" class="market-popular">
            <span v-if="popularSets.length">{{ t('home.landing.popular') }}</span>
            <button
              v-for="item in popularSets"
              :key="item.url_name"
              type="button"
              :title="localItemName(item)"
              @click="searchPopular(item)"
            >
              {{ item.item_name.slice(0, -4) }}
            </button>
          </div>
        </div>
      </header>
      <nav class="market-shortcuts" :aria-label="t('nav.heading')">
        <NuxtLink
          v-for="link in shortcuts"
          :key="link.to"
          no-prefetch
          :to="localePath(link.to)"
          @click="trackAction('home_shortcut', { target_route: link.to })"
        >
          <v-icon size="20" aria-hidden="true">{{ link.icon }}</v-icon>
          <span>{{ t(link.label) }}</span>
          <v-icon class="shortcut-arrow" size="18" aria-hidden="true">mdi-chevron-right</v-icon>
        </NuxtLink>
      </nav>
      <!-- Keep the same table through hydration. CSS selects the visible
           header and lays out cards without guessing the viewport on the server. -->
      <section id="market-prices" class="market-board" tabindex="-1" :aria-label="t('home.h1')">
        <!-- The rows the page opened with stay: this says why there are no more, and tries again. -->
        <CatalogueEmpty v-if="opening && items.failed && tableItems.length" />
        <v-data-table
          hide-default-header
          :mobile="false"
          show-select
          return-object
          item-value="url_name"
          v-model="selectedItems"
          v-model:expanded="expandedRows"
          :multi-sort="multiSort"
          v-model:sort-by="sortBy"
          v-model:page="marketPage"
          :headers="headers"
          :items="tableItems"
          v-model:items-per-page="perPage"
          :items-per-page-options="[10, 20, 30, 40, 50]"
          :page-text="pageText"
          class="money_table"
          @update:page="onPageUpdate"
          @update:sort-by="onSortBy"
        >
          <template #thead>
            <thead>
              <VDataTableHeaders :multi-sort="multiSort" select-all-label="home.a11y.selectAll" />
              <!-- Stacked cells share one column, including the sort control. -->
              <VDataTableHeaders mobile :header-props="{ colspan: 1 }" :multi-sort="multiSort" select-all-label="home.a11y.selectAll">
                <template #mobile.header="{ columns, toggleSort, getSortIcon, allSelected, someSelected, selectAll }">
                  <div class="market-sort">
                    <v-select
                      :model-value="multiSort ? sortBy.map(sort => sort.key) : sortBy[0]?.key"
                      :multiple="multiSort"
                      :chips="multiSort"
                      :label="t('home.landing.sort')"
                      :items="columns.filter(column => column.sortable)"
                      item-value="key"
                      :menu-props="marketMenu"
                      hide-details
                      density="compact"
                      variant="outlined"
                      :clearable="multiSort"
                      @update:model-value="updateMobileSort"
                    >
                      <template v-if="multiSort" #chip="{ item }">
                        <v-chip
                          size="small"
                          role="button"
                          :append-icon="getSortIcon(item)"
                          @mousedown.stop.prevent
                          @click.stop="toggleSort(item, undefined, true)"
                        >
                          {{ item.title }}
                        </v-chip>
                      </template>
                    </v-select>
                    <v-btn
                      v-if="!multiSort"
                      variant="outlined"
                      class="market-icon"
                      :icon="sortBy[0]?.order === 'desc' ? 'mdi-sort-descending' : 'mdi-sort-ascending'"
                      :aria-label="sortDirectionLabel"
                      :title="sortDirectionLabel"
                      :disabled="!sortBy.length"
                      @click="reverseMobileSort"
                    />
                    <v-checkbox-btn
                      :aria-label="t('home.a11y.selectAll')"
                      :model-value="allSelected"
                      :indeterminate="someSelected && !allSelected"
                      @update:model-value="selectAll"
                    />
                  </div>
                </template>
              </VDataTableHeaders>
            </thead>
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
              <div class="market-toolbar">
                <h2 :title="t('home.landing.board')">
                  <v-icon aria-hidden="true" size="24">mdi-chart-line</v-icon>
                  {{ t('home.landing.eyebrow') }}
                </h2>
                <div class="market-filters" :class="{ 'market-filters--open': filtersOpen }">
                  <v-select
                    v-model="selection"
                    :label="t('home.landing.category')"
                    :items="selectionOptions"
                    :menu-props="marketMenu"
                    hide-details
                    variant="outlined"
                    density="compact"
                    @update:model-value="trackFilter('category', $event)"
                  />
                  <v-text-field
                    v-model="min_volume"
                    type="number"
                    min="0"
                    :label="t('home.filters.minVolume')"
                    placeholder="10"
                    persistent-placeholder
                    hide-details
                    variant="outlined"
                    density="compact"
                  />
                </div>
                <div class="market-tools">
                  <v-btn
                    variant="outlined"
                    class="filter-toggle"
                    :aria-label="t('home.landing.filters')"
                    :title="t('home.landing.filters')"
                    :aria-expanded="filtersOpen"
                    aria-controls="market-advanced"
                    prepend-icon="mdi-tune-variant"
                    @click="toggleFilters"
                  >
                    {{ t('home.landing.filters') }}
                    <span v-if="activeFilters" class="filter-count">{{ activeFilters }}</span>
                  </v-btn>
                  <v-btn
                    class="watch-filter"
                    :disabled="!watchedCount"
                    variant="outlined"
                    :aria-pressed="watchedOnly"
                    :aria-label="t('portfolio.watching', { n: watchedCount })"
                    :title="t('portfolio.watching', { n: watchedCount })"
                    :prepend-icon="watchedOnly ? 'mdi-star' : 'mdi-star-outline'"
                    @click="toggleWatched"
                  >
                    {{ watchedCount }}
                  </v-btn>
                  <v-btn
                    variant="outlined"
                    icon="mdi-restore"
                    class="market-icon"
                    :title="t('home.a11y.resetFilters')"
                    :aria-label="t('home.a11y.resetFilters')"
                    @click="reset"
                  />
                </div>
                <div id="market-advanced" v-show="filtersOpen" class="market-advanced">
                  <v-autocomplete
                    v-model="includedTags"
                    :items="availableTags"
                    item-title="text"
                    item-value="value"
                    :label="t('home.advanced.includeTags')"
                    placeholder="Prime"
                    persistent-placeholder
                    :menu-props="marketMenu"
                    multiple
                    chips
                    closable-chips
                    density="compact"
                    variant="outlined"
                    hide-details
                    @update:model-value="trackFilter('include_tags', $event?.length ?? 0)"
                  />
                  <v-radio-group v-model="tagLogic" inline density="compact" hide-details>
                    <v-radio :label="t('home.advanced.and')" value="AND" />
                    <v-radio :label="t('home.advanced.or')" value="OR" />
                  </v-radio-group>
                  <v-autocomplete
                    v-model="excludedTags"
                    :items="availableTags"
                    item-title="text"
                    item-value="value"
                    :label="t('home.advanced.excludeTags')"
                    placeholder="Relic"
                    persistent-placeholder
                    :menu-props="marketMenu"
                    multiple
                    chips
                    closable-chips
                    density="compact"
                    variant="outlined"
                    hide-details
                    @update:model-value="trackFilter('exclude_tags', $event?.length ?? 0)"
                  />
                  <v-btn
                    variant="outlined"
                    @click="clearTags"
                    :disabled="includedTags.length === 0 && excludedTags.length === 0"
                  >
                    {{ t('home.advanced.clearTags') }}
                  </v-btn>
                  <div class="market-advanced__options">
                    <v-checkbox v-model="avgPrice" :label="t('home.options.avgPrices')" hide-details />
                    <v-checkbox v-model="multiSort" :label="t('home.options.multiSort')" hide-details />
                  </div>
                </div>
                <div v-if="selectedItems.length" class="market-compare">
                  <span>{{ t('home.compare.selected', { n: selectedItems.length }, selectedItems.length) }}</span>
                  <v-btn variant="flat" color="primary" @click="openCompare">
                    {{ t('home.compare.compareBtn') }}
                  </v-btn>
                  <v-btn class="market-icon" icon="mdi-close" variant="outlined" :aria-label="t('home.a11y.clearSelection')" @click="clearSelection" />
                </div>
              </div>
            </v-theme-provider>
          </template>
          <template #no-data>
            <CatalogueEmpty>
              <p role="status" class="mb-2">{{ t('portfolio.noMatches') }}</p>
              <v-btn variant="outlined" prepend-icon="mdi-restore" @click="reset">
                {{ t('home.a11y.resetFilters') }}
              </v-btn>
            </CatalogueEmpty>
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
          <!-- What repeats in every row (the row, its cells, the check, the buttons, the tags) is a plain element with
               Vuetify's classes: 50 rows of components hold a phone for seconds. -->
          <template #item="{ item, internalItem, index, columns, isSelected, toggleSelect }">
            <tr class="v-data-table__tr" :class="rowClass(item)">
              <td
                v-for="column in columns"
                :key="column.key"
                class="v-data-table__td v-data-table-column--align-start"
                :class="{ 'v-data-table-column--no-padding v-data-table__td--select-row': column.key === 'data-table-select' }"
                :style="{ width: typeof column.width === 'number' ? `${column.width}px` : column.width }"
                v-bind="marketCellProps({ column })"
              >
                <template v-if="column.key === 'data-table-select'">
                  <div
                    class="v-selection-control v-selection-control--density-default v-checkbox-btn row-check"
                    :class="{ 'v-selection-control--dirty': isSelected(internalItem) }"
                  >
                    <div class="v-selection-control__wrapper">
                      <div class="v-selection-control__input">
                        <i class="mdi v-icon v-icon--size-default notranslate" :class="isSelected(internalItem) ? 'mdi-checkbox-marked' : 'mdi-checkbox-blank-outline'" aria-hidden="true" />
                        <input type="checkbox" :checked="isSelected(internalItem)" :aria-label="t('home.a11y.selectRow')" @change="toggleSelect(internalItem)" />
                      </div>
                    </div>
                  </div>
                </template>
                <template v-else-if="column.key === 'item_name'">
                  <div class="market-item" @click="onCardTap($event, item)">
                    <img
                      width="50"
                      height="50"
                      loading="lazy"
                      style="object-fit: contain"
                      alt=""
                      :src="'https://warframe.market/static/assets/' + item.thumb"
                    />
                    <div class="market-item__body">
                      <span class="item-name-line">
                        <a
                          class="no_link"
                          target="_blank"
                          :href="'https://warframe.market/items/' + item.url_name"
                          @click="onMarketLink(item, index)"
                        >{{ localItemName(item) }}</a>
                      </span>
                      <div class="item-actions">
                        <MarketWatchButton :url-name="item.url_name" :item-name="item.item_name" source="home" />
                        <button
                          v-if="isRankableItem(item)"
                          type="button"
                          class="v-btn v-btn--density-default v-btn--size-small v-btn--variant-outlined rank-toggle"
                          :aria-expanded="isRankExpanded(item)"
                          :aria-label="rankToggleAria(item)"
                          @click.stop="toggleRankRow(item)"
                        >
                          <span class="v-btn__overlay" />
                          <span class="v-btn__content">
                            <i class="mdi v-icon v-icon--size-small notranslate" :class="isRankExpanded(item) ? 'mdi-chevron-up' : 'mdi-chevron-down'" aria-hidden="true" />
                            <span class="rank-toggle__label">{{ rankToggleText(item) }}</span>
                          </span>
                        </button>
                        <NuxtLink
                          v-if="item.item_name.endsWith(' Set')"
                          no-prefetch
                          class="v-btn v-btn--density-default v-btn--size-small v-btn--variant-outlined"
                          :to="localePath('/set/' + item.url_name)"
                          @click="trackAction('set_page_nav', { item_name: item.item_name })"
                          ><span class="v-btn__overlay" /><span class="v-btn__content">{{ t('nav.items.setVsParts') }}</span></NuxtLink
                        >
                        <NuxtLink
                          v-if="item.tags.includes('relic')"
                          no-prefetch
                          class="v-btn v-btn--density-default v-btn--size-small v-btn--variant-outlined"
                          :to="localePath('/relic/' + item.url_name)"
                          @click="trackAction('relic_page_nav', { item_name: item.item_name })"
                          ><span class="v-btn__overlay" /><span class="v-btn__content">{{ t('home.row.relicCalculator') }}</span></NuxtLink
                        >
                      </div>
                    </div>
                    <button
                      type="button"
                      class="v-btn v-btn--icon v-btn--density-default v-btn--size-default v-btn--variant-outlined detail-toggle market-icon"
                      :aria-label="t(hasDetails(item) ? 'home.landing.hide' : 'home.landing.details') + ' · ' + localItemName(item)"
                      :aria-expanded="hasDetails(item)"
                      @click="toggleDetails(item)"
                    >
                      <span class="v-btn__overlay" />
                      <span class="v-btn__content"><i class="mdi v-icon v-icon--size-default notranslate" :class="hasDetails(item) ? 'mdi-chevron-up' : 'mdi-chevron-down'" aria-hidden="true" /></span>
                    </button>
                  </div>
                </template>
                <!-- Live buy/sell open the order-book dialog (5 best buyers/sellers +
                     whisper). Clicking the number shows the depth behind it. -->
                <template v-else-if="column.key === 'market.buy'">
                  <button type="button" class="price-open" :aria-label="t('components.orderBook.openBuyAria', { price: fixPrice(item.market.buy) })" @click.stop="openOrderBook(item)">
                    {{ fixPrice(item.market.buy) }}
                    <i class="mdi mdi-book-open-variant v-icon v-icon--size-x-small text-primary notranslate" aria-hidden="true" />
                  </button>
                </template>
                <template v-else-if="column.key === 'market.sell'">
                  <button type="button" class="price-open" :aria-label="t('components.orderBook.openSellAria', { price: fixPrice(item.market.sell) })" @click.stop="openOrderBook(item)">
                    {{ fixPrice(item.market.sell) }}
                    <i class="mdi mdi-book-open-variant v-icon v-icon--size-x-small text-primary notranslate" aria-hidden="true" />
                  </button>
                </template>
                <template v-else-if="column.key === 'market.buyAvg'">
                  <button type="button" class="price-open" :aria-label="t('components.orderBook.openBuyAria', { price: fixPrice(item.market.buyAvg) })" @click.stop="openOrderBook(item)">
                    {{ fixPrice(item.market.buyAvg) }}
                    <i class="mdi mdi-book-open-variant v-icon v-icon--size-x-small text-primary notranslate" aria-hidden="true" />
                  </button>
                </template>
                <template v-else-if="column.key === 'market.sellAvg'">
                  <button type="button" class="price-open" :aria-label="t('components.orderBook.openSellAria', { price: fixPrice(item.market.sellAvg) })" @click.stop="openOrderBook(item)">
                    {{ fixPrice(item.market.sellAvg) }}
                    <i class="mdi mdi-book-open-variant v-icon v-icon--size-x-small text-primary notranslate" aria-hidden="true" />
                  </button>
                </template>
                <template v-else-if="column.key === 'market.avg_price'">
                   {{ fixPrice(item.market.avg_price) }}
                </template>
                <template v-else-if="column.key === 'market.diff'">
                  {{ spreadOf(item.market) ?? '—' }}
                </template>
                <template v-else-if="column.key === 'market.last_completed'">
                  <LastTransactionCell
                    :last-completed="item.market.last_completed"
                    :show-icon="true"
                    @click="openTransactionDetails(item)"
                  />
                </template>
                <template v-else-if="column.key === 'priceUpdate'">
                  {{ fixDate(item.priceUpdate) }}
                </template>
                <template v-else-if="column.key === 'tags'">
                  <div class="d-flex flex-wrap tag-cell">
                    <button
                      v-for="(tag, index) in item.tags"
                      :key="index"
                      type="button"
                      class="v-chip v-chip--link v-chip--density-default v-chip--size-small v-chip--variant-tonal"
                      :class="{ 'text-primary': includedTags.includes(tag) }"
                      :aria-pressed="includedTags.includes(tag)"
                      @click.stop="addTagToFilter(tag)"
                    >
                      <span class="v-chip__overlay" /><span class="v-chip__underlay" />
                      <span class="v-chip__content">{{ tagName(tag) }}</span>
                    </button>
                  </div>
                </template>
                <template v-else-if="column.key === 'drops'">
                  <button
                    type="button"
                    class="v-btn v-btn--density-default v-btn--size-small v-btn--variant-outlined market-drops"
                    @click="openDrops(item)"
                  >
                    <span class="v-btn__overlay" /><span class="v-btn__content">{{ t('col_drops') }}</span>
                  </button>
                </template>
                <template v-else>{{ internalItem.columns[column.key!] }}</template>
              </td>
            </tr>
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

      <AdFreeNote />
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

    <SiteReviews />

    <!-- Open Source Project Information -->
    <v-card class="market-source mt-4 mb-3" variant="outlined">
      <v-card-text class="text-center">
        <div class="d-flex align-center justify-center mb-3">
          <v-icon size="large" class="mr-3" color="white">mdi-open-source-initiative</v-icon>
          <h2 class="text-h6">{{ t('open_source_project') }}</h2>
        </div>
        <p class="mb-3">{{ t('github_description') }}</p>
        <div class="d-flex flex-wrap justify-center gap-2">
          <GitHubButton variant="outlined" :text="t('view_source_code')" />
          <v-btn
            color="primary"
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
import { useGoTo, useLocale } from 'vuetify'
import { VDataTableHeaders } from 'vuetify/components'
import type { OrderBook } from '~/composables/useOrderBook'


const base = useApiBase()
const { t, locale } = useI18n()
const { tagName } = useItemTag()
const marketClock = useState<number>('market-freshness-clock', () => Date.now())
const localePath = useLocalePath()
const { localItemName } = useLocalizedName()
const goTo = useGoTo()
const { t: vuetifyText } = useLocale()
const { trackAction, trackDialog, trackFilter, trackMarketOpen, trackSearch, trackSort } = useAnalytics()

const items = useItemsStore()
const opening = computed(() => (items.allItems.length || !items.opening?.items.length ? null : items.opening))
const allItems = computed<any[]>(() => opening.value?.items ?? items.allItems)
const { watchlist } = useUserData()
const watchedCount = computed(() => Object.keys(watchlist.value).length)
const watchedOnly = ref(false)
const suggestions = computed(() => allItems.value.map((item) => localItemName(item)))
// Use the same 48-hour market volume as the default table, independently
// of the current search. The displayed Prime names are the canonical game names.
const popularSets = computed(() => popularPrimeSets(allItems.value))
const marketMenu = { contentClass: 'market-popover' }
const shortcuts = [
  // First on purpose: it is the page people look for on Google every week.
  { to: '/circuit', label: 'nav.items.circuit', icon: 'mdi-calendar-sync' },
  { to: '/baro', label: 'nav.items.baro', icon: 'mdi-storefront-outline' },
  { to: '/comparison', label: 'nav.items.setVsParts', icon: 'mdi-scale-balance' },
  { to: '/relics-value', label: 'nav.items.relicValue', icon: 'mdi-diamond-stone' },
  { to: '/guides', label: 'nav.items.knowledgeCenter', icon: 'mdi-book-open-page-variant' },
  { to: '/portfolio', label: 'account.links.alerts', icon: 'mdi-bell-outline' },
]

// Live community-feedback thread linked from the reddit banner below.
const redditThreadUrl =
  'https://www.reddit.com/r/Warframe/comments/1uuu7gj/built_a_free_opensource_market_analytics_tool_to/'

const route = useRoute()
// Shallow, as the store keeps them: sorting thousands of items through deep proxies holds a phone for a second.
const all_items = shallowRef<any[]>([])
// The server and the first paint need only the page they show; the browser takes the rest once it is idle.
const idle = ref(false)
onNuxtReady(() => { idle.value = true })
const wholeTable = computed(() => idle.value && !opening.value)
const tableItems = computed(() => {
  if (wholeTable.value) return all_items.value
  // The rows the page opened with answer no search, filter or order: the list says it is loading instead.
  return opening.value && !asOpened.value ? [] : mostTraded(all_items.value, FIRST_ROWS)
})
// Until then the count of the footer comes from here: the table only knows the rows it was given.
const perPage = ref(FIRST_ROWS)
const pageText = computed(() => {
  const rows = tableItems.value.length
  if (wholeTable.value || !rows) return undefined
  return vuetifyText('$vuetify.dataFooter.pageText', (marketPage.value - 1) * perPage.value + 1,
    Math.min(marketPage.value * perPage.value, rows), opening.value?.total ?? all_items.value.length)
})
// How many a search found, once there is a market to search.
const found = () => (opening.value ? undefined : all_items.value.length)
const min_volume = ref(0)
// Deep-linkable search (?q=…): powers the WebSite SearchAction / sitelinks
// searchbox declared in app.vue and lets any /?q=ash+prime link land pre-filtered.
const search = ref<string | null>(typeof route.query.q === 'string' && route.query.q ? route.query.q : null)
const avgPrice = ref(false)
const selection = ref('All')
const hasScroll = ref(false)
const scrollWidth = ref<string | number>(0)
const includedTags = ref<string[]>([])
const excludedTags = ref<string[]>([])
const tagLogic = ref('AND')
const selectedItems = shallowRef<any[]>([])
const expandedRows = shallowRef<any[]>([])
// The table knows its rows by object, and each refresh of the prices brings new ones.
watch(allItems, (list) => {
  for (const rows of [selectedItems, expandedRows]) if (rows.value.length) rows.value = sameRows(rows.value, list)
})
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
const asOpened = computed(() => {
  const [first, ...others] = sortBy.value
  return !search.value?.trim() && !activeFilters.value && !watchedOnly.value
    && !others.length && first?.key === 'market.volume' && first.order === 'desc'
})
const multiSort = ref(false)
const marketPage = ref(1)
const sortDirectionLabel = computed(() => vuetifyText(
  sortBy.value[0]?.order === 'desc'
    ? '$vuetify.dataTable.ariaLabel.activateAscending'
    : '$vuetify.dataTable.ariaLabel.activateDescending',
))
const filtersOpen = ref(false)
const activeFilters = computed(() =>
  Number(selection.value !== 'All') + Number(min_volume.value > 0)
  + includedTags.value.length + excludedTags.value.length
  + Number(avgPrice.value) + Number(multiSort.value),
)
const detailedItems = ref(new Set<string>())
const transactionDialog = ref(false)
useReturnFocus(transactionDialog)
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
      text: tagName(tag),
      value: tag,
    }))
})

// Category filter options. The `value` stays the English key `filterSelect`
// switches on; only the displayed `title` is localized.
const selectionKeys = ['All', 'Warframe', 'Arcane', 'Weapon', 'Sentinel', 'Imprint', 'Mod', 'Relic']
const selectionOptions = computed(() =>
  selectionKeys.map((k) => ({ title: t('home.filters.categories.' + k), value: k })),
)

const orderOf = (key: string) => sortBy.value.find((s) => s.key === key)?.order
// Items without a price go last in both directions: the cheapest first must not open on a page of dashes.
// The comparison dialog shows these columns in an order of its own, and passes it.
const byPrice = (key: string, price = (value: any) => value) => (a: any, b: any, order = orderOf(key)) =>
  compareSpread(price(a) || null, price(b) || null, order)

const headers = computed(() => {
  const toReturn: any[] = [
    { title: t('col_name'), key: 'item_name', width: 'auto' },
    { title: t('home.headers.buyLive'), key: 'market.buy', width: 'auto', sort: byPrice('market.buy') },
    { title: t('home.headers.sellLive'), key: 'market.sell', width: 'auto', sort: byPrice('market.sell') },
    { title: t('home.headers.avgSold'), key: 'market.avg_price', width: 'auto', sort: byPrice('market.avg_price') },
    {
      title: t('home.headers.latestTrades'),
      key: 'market.last_completed',
      width: 'auto',
      sort: byPrice('market.last_completed', (trade) => trade?.avg_price),
    },
    {
      title: t('col_diff'),
      key: 'market.diff',
      width: 'auto',
      value: (item: any) => spreadOf(item.market),
      sort: (a: number | null, b: number | null, order = orderOf('market.diff')) => compareSpread(a, b, order),
    },
    { title: t('home.landing.volume'), key: 'market.volume', width: 'auto' },
    { title: t('col_tags'), key: 'tags' },
    { title: t('home.headers.updated'), key: 'priceUpdate' },
    { title: t('col_drops'), key: 'drops', sortable: false },
  ]
  if (avgPrice.value) {
    toReturn[1] = { title: t('home.headers.buyAvg'), key: 'market.buyAvg', width: 'auto', sort: byPrice('market.buyAvg') }
    toReturn[2] = { title: t('home.headers.sellAvg'), key: 'market.sellAvg', width: 'auto', sort: byPrice('market.sellAvg') }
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
// A new filter starts at its first page. The refresh of the catalogue also calls filter(): that one keeps the page.
watch([search, selection, min_volume, includedTags, excludedTags, tagLogic, watchedOnly], () => { marketPage.value = 1 }, { deep: true })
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
  if (!import.meta.client || !window.matchMedia('(max-width: 1199.98px)').matches) return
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
  if (!price) return '—'
  return Math.round(price * 100) / 100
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
  trackFilter('watchlist', watchedOnly.value, { results_count: found() })
}

function reset() {
  trackAction('filters_reset')
  marketPage.value = 1
  avgPrice.value = false
  multiSort.value = false
  sortBy.value = [{ key: 'market.volume', order: 'desc' }]
  selectedItems.value = []
  clearConstraints()
  search.value = null
  filter()
}

function clearConstraints() {
  watchedOnly.value = false
  selection.value = 'All'
  min_volume.value = 0
  includedTags.value = []
  excludedTags.value = []
  tagLogic.value = 'AND'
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

// Record explicit searches here. Background catalogue updates also call filter().
function searchPopular(item: { item_name: string; url_name: string }) {
  clearConstraints()
  search.value = localItemName(item)
  trackAction('home_popular', { item_name: item.item_name })
  onFilterSubmit()
}

function onSearchEnter(event: KeyboardEvent) {
  // Listen on the form so the combobox can finish its own keyboard selection first.
  if (event.isComposing || !(event.target instanceof HTMLInputElement)) return
  event.preventDefault()
  event.target.blur()
  nextTick(onFilterSubmit)
}

function onFilterSubmit() {
  marketPage.value = 1
  filter()
  trackFilter('home_filters', selection.value, {
    min_volume: Number(min_volume.value) || 0,
    tag_count: includedTags.value.length + excludedTags.value.length,
    has_search: !!search.value,
    results_count: found(),
  })
  if (search.value?.trim()) {
    trackSearch(String(search.value), found(), { method: 'submit' })
  }
  nextTick(() => {
    const board = document.getElementById('market-prices')
    board?.focus({ preventScroll: true })
    board?.scrollIntoView({
      block: 'start',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  })
}

function toggleFilters() {
  filtersOpen.value = !filtersOpen.value
  if (filtersOpen.value) trackAction('advanced_filters_open')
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

// Vuetify's built-in mobile sort is always underlined. Keep the same
// column model, including priority and direction, in the outlined control.
function updateMobileSort(value: string | string[] | null) {
  const keys = Array.isArray(value) ? value : value ? [value] : []
  sortBy.value = keys.map(key => sortBy.value.find(sort => sort.key === key) ?? { key, order: 'asc' })
  marketPage.value = 1
  onSortBy(sortBy.value)
}

function reverseMobileSort() {
  const current = sortBy.value[0]
  if (!current) return
  current.order = current.order === 'asc' ? 'desc' : 'asc'
  marketPage.value = 1
  onSortBy(sortBy.value)
}

function hasDetails(item: { url_name: string }) {
  return detailedItems.value.has(item.url_name)
}

function toggleDetails(item: { url_name: string }) {
  if (hasDetails(item)) detailedItems.value.delete(item.url_name)
  else detailedItems.value.add(item.url_name)
}

function marketCellProps({ column }: { column: { key?: string | null; title?: string } }) {
  const key = column.key
  const label = key === 'market.buy' ? t('home.landing.buy')
    : key === 'market.sell' ? t('home.landing.sell') : column.title
  return { 'data-col': key, 'data-label': label }
}

function tableSource() {
  return window.matchMedia('(max-width: 1199.98px)').matches ? 'mobile_card' : 'table'
}

/** On the phone layout the whole head of a card opens it, not only its arrow. */
function onCardTap(event: MouseEvent, item: any) {
  if (tableSource() === 'mobile_card' && !(event.target as Element).closest('a, button')) toggleDetails(item)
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

function rowClass(item: any) {
  return [row_classes(item), { 'market-row--open': hasDetails(item) }]
}

// Debounced: paging through a 4k-row table fires update:page on every click,
// and only the page the user settles on is worth an event.
let pageTrackTimer: ReturnType<typeof setTimeout> | null = null

function onPageUpdate(page?: number) {
  goTo('.market-board', { offset: -72 })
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

<style scoped src="~/assets/market-home.css"></style>

<style scoped>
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
    linear-gradient(180deg, var(--deep) 0%, var(--dusk) 100%);
  border: 1px solid rgba(var(--orokin-rgb), 0.28);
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
.rd-banner__eyebrow { font-family: 'Rajdhani', sans-serif; text-transform: uppercase; letter-spacing: 0.18em; font-size: 0.75rem; color: #ff4500; margin-bottom: 3px; }
.rd-banner__title { font-family: 'Cinzel', serif; color: var(--gold-ink); font-size: 1.05rem; line-height: 1.25; font-weight: 400; margin: 0; }
.rd-banner__sub { color: var(--silver); font-size: 0.86rem; margin-top: 4px; line-height: 1.5; }
.rd-banner__cta.v-btn {
  flex: 0 0 auto;
  font-family: 'Rajdhani', sans-serif !important;
  font-weight: 700 !important;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  font-size: 0.82rem !important;
  color: var(--on-gold) !important;
  background: var(--orokin) !important;
  min-height: var(--control-size);
  height: auto;
  padding-block: 8px;
  max-width: 100%;
  border-radius: var(--control-radius);
  box-shadow: none;
}
.rd-banner__cta :deep(.v-btn__content) { white-space: normal; text-align: center; }
.rd-banner__cta.v-btn:hover { background: var(--gold-ink) !important; }
@media (max-width: 700px) {
  .rd-banner { flex-wrap: wrap; }
  .rd-banner__cta.v-btn { width: 100%; }
}
.rank-detail-row td {
  background: var(--pit) !important;
  padding: 0 !important;
}
.rank-detail {
  padding: 14px 18px 18px;
  border-top: 1px solid rgba(var(--energy-rgb), 0.18);
  border-bottom: 1px solid rgba(var(--orokin-rgb), 0.2);
}
.rank-detail__state {
  min-height: 54px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: #aeb5c9;
}
.rank-detail__state--error { color: var(--rose-pale); }
.rank-grid {
  background: transparent !important;
  font-variant-numeric: tabular-nums;
}
.rank-grid :deep(.v-table__wrapper) { background: transparent; }
.rank-grid :deep(th) {
  background: var(--deep) !important;
  color: var(--slate) !important;
  font-family: 'Rajdhani', sans-serif;
  font-size: 0.75rem;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
.rank-grid :deep(td) {
  background: var(--pit) !important;
  color: var(--ink) !important;
  border-color: rgba(255, 255, 255, 0.07) !important;
}
.rank-grid :deep(tbody tr:hover td) { background: rgba(var(--energy-rgb), 0.035) !important; }
.rank-badge {
  display: inline-grid;
  place-items: center;
  min-width: 30px;
  height: 24px;
  padding: 0 7px;
  color: var(--gold-ink);
  border: 1px solid rgba(var(--orokin-rgb), 0.38);
  background: rgba(var(--orokin-rgb), 0.06);
}
.rank-badge--amber {
  color: #f2c66d;
  border-color: rgba(242, 198, 109, 0.5);
  background: rgba(242, 198, 109, 0.08);
}
.rank-badge--cyan {
  color: #7ce4e0;
  border-color: rgba(var(--energy-rgb), 0.45);
  background: rgba(var(--energy-rgb), 0.08);
}
</style>

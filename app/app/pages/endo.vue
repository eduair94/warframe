<template>
  <div class="an">
    <div class="an-console">
      <!-- Hero -->
      <header class="an-hero">
        <div class="an-hero__text">
          <div class="an-eyebrow">{{ t('endo.eyebrow') }}</div>
          <i18n-t v-if="direction === 'flip'" keypath="endo.hero.titleFlip" tag="h1" class="an-title">
            <template #endo><span class="accent-b">{{ t('endo.hero.endoWord') }}</span></template>
            <template #platinum><span class="accent-a">{{ t('endo.hero.platinumWord') }}</span></template>
          </i18n-t>
          <i18n-t v-else keypath="endo.hero.titleSources" tag="h1" class="an-title">
            <template #endo><span class="accent-a">{{ t('endo.hero.endoWord') }}</span></template>
            <template #platinum><span class="accent-b">{{ t('endo.hero.platinumWord') }}</span></template>
          </i18n-t>
          <i18n-t v-if="direction === 'flip'" keypath="endo.hero.ledeFlip" tag="p" class="an-lede">
            <template #partlyRanked><em>{{ t('endo.hero.ledePartlyRanked') }}</em></template>
            <template #wellTraded><b>{{ t('endo.hero.ledeWellTraded') }}</b></template>
          </i18n-t>
          <p v-else class="an-lede">{{ t('endo.hero.ledeSources') }}</p>
        </div>
        <client-only>
          <template #fallback><div class="an-hero__hold" aria-hidden="true"></div></template>
          <div v-if="direction === 'flip' && topFlip" class="an-hero__deal">
            <div class="an-hero__deal-label">{{ t('endo.hero.flipDealLabel') }}</div>
            <div class="an-hero__deal-plat">{{ fmtNum(topFlip.eval.best.platPer1kEndo) }}<span>p/1k</span></div>
            <a class="an-hero__deal-name" :href="mkt(topFlip.url_name)" target="_blank" rel="noopener" @click="trackMarket(topFlip.item_name, 'hero')">
              {{ localItemName(topFlip) }} →
            </a>
            <div class="an-hero__deal-sub">{{ t('endo.hero.flipDealSub', { rank: rankLabel(topFlip.eval.best.rank), profit: fmtPlat(topFlip.eval.best.profit) }) }}</div>
          </div>
          <div v-else-if="direction === 'sources' && topSource" class="an-hero__deal">
            <div class="an-hero__deal-label">{{ t('endo.hero.srcDealLabel') }}</div>
            <div class="an-hero__deal-plat">{{ fmtNum(topSource.endoPerPlat) }}<span>e/p</span></div>
            <a class="an-hero__deal-name" :href="topSource.link" target="_blank" rel="noopener" @click="trackSourceOpen(topSource, 'hero')">{{ topSource.name }} →</a>
            <div class="an-hero__deal-sub">{{ t('endo.hero.srcDealSub', { endo: fmtEndo(topSource.endo), plat: fmtPlat(topSource.plat) }) }}</div>
          </div>
          <div v-else-if="!ready" class="an-hero__hold" aria-hidden="true"></div>
        </client-only>
      </header>

      <MarketTool :ready="ready" :failed="loadError" :kept="!!opening.rows.length" @retry="retry">
        <template #fallback>
          <p v-if="opening.empty" class="an-empty" :role="opening.empty === 'endo.flip.loadError' ? 'alert' : undefined">{{ t(opening.empty) }}</p>
          <SeoFallbackTable
            v-else
            :caption="t('endo.eyebrow')"
            :name-label="fallbackNameLabel"
            :columns="fallbackColumns"
            :rows="opening.rows"
          />
        </template>

        <!-- Direction toggle + freshness -->
        <div class="an-dir">
          <v-btn-toggle v-model="direction" mandatory density="compact" class="an-dir__toggle" @update:model-value="onDirectionChange">
            <v-btn value="flip" :aria-pressed="direction === 'flip'" size="small">{{ t('endo.dir.spend') }}</v-btn>
            <v-btn value="sources" :aria-pressed="direction === 'sources'" size="small">{{ t('endo.dir.getCheap') }}</v-btn>
          </v-btn-toggle>
          <div class="an-dir__right">
            <span v-if="updatedLabel" class="an-fresh" :title="t('endo.dir.freshTitle')">
              <v-icon size="14">mdi-clock-outline</v-icon> {{ t('endo.dir.updated', { time: updatedLabel }) }}
            </span>
            <NuxtLink :to="localePath('/guides/endo')" class="endo-guide-link">{{ t('endo.dir.guide') }} →</NuxtLink>
          </div>
        </div>

        <!-- ============ DIRECTION A: MOD FLIP ============ -->
        <template v-if="direction === 'flip'">
          <div class="an-stats">
            <div class="an-stat">
              <div class="an-stat__num">{{ flipStats.total }}</div>
              <div class="an-stat__lbl">{{ t('endo.flipStats.flippable') }}</div>
            </div>
            <div class="an-stat">
              <div class="an-stat__num is-good">{{ fmtNum(flipStats.best) }}</div>
              <div class="an-stat__lbl">{{ t('endo.flipStats.bestEff') }}</div>
            </div>
            <div class="an-stat">
              <div class="an-stat__num is-gold">{{ fmtPlat(flipStats.topProfit) }}p</div>
              <div class="an-stat__lbl">{{ t('endo.flipStats.biggestProfit') }}</div>
            </div>
            <div class="an-stat">
              <div class="an-stat__num is-alt">{{ flipStats.partial }}</div>
              <div class="an-stat__lbl">{{ t('endo.flipStats.bestPartRanked') }}</div>
            </div>
          </div>

          <section class="an-filters">
            <div class="an-filters__row">
              <v-text-field v-model="search" density="compact" hide-details clearable prepend-inner-icon="mdi-magnify" :label="t('endo.filters.searchMod')" placeholder="Serration" persistent-placeholder class="an-search"></v-text-field>
              <div class="an-sortctl">
                <v-select v-model="flipSortBy" :items="flipSortOptions" item-title="text" item-value="value" density="compact" hide-details :label="t('endo.filters.sortBy')" class="an-field" style="flex:1 1 190px" @update:model-value="onFlipSortSelect"></v-select>
                <v-btn :icon="flipSortDir === 'desc' ? 'mdi-sort-descending' : 'mdi-sort-ascending'" size="small" variant="tonal" color="var(--gold)" :title="flipSortDir === 'desc' ? t('endo.filters.descending') : t('endo.filters.ascending')" @click="toggleFlipSortDir"></v-btn>
              </div>
              <v-btn variant="text" size="small" class="an-advbtn" :append-icon="showAdv ? 'mdi-chevron-up' : 'mdi-tune-variant'" @click="toggleAdv">{{ t('endo.filters.filtersSettings') }}</v-btn>
            </div>

            <v-expand-transition>
              <!-- Nobody sees these thirteen controls until they open them: they are made then. -->
              <div v-if="showAdv" class="an-adv">
                <!-- Settings: pricing model -->
                <div class="an-adv__section">{{ t('endo.filters.pricingModel') }}</div>
                <div class="an-adv__settings">
                  <div class="an-set">
                    <div class="an-set__lbl">{{ t('endo.filters.sellMaxedAt') }}</div>
                    <v-btn-toggle v-model="sellBasis" mandatory density="compact" class="an-minitoggle" @update:model-value="onSellBasisChange">
                      <v-btn value="ask" :aria-pressed="sellBasis === 'ask'" size="x-small">{{ t('endo.filters.currentAsk') }}</v-btn>
                      <v-btn value="instant" :aria-pressed="sellBasis === 'instant'" size="x-small">{{ t('endo.filters.instant') }}</v-btn>
                      <v-btn value="avg" :aria-pressed="sellBasis === 'avg'" size="x-small">{{ t('endo.filters.avg48h') }}</v-btn>
                    </v-btn-toggle>
                  </div>
                  <div class="an-set">
                    <div class="an-set__lbl">{{ t('endo.filters.buyIn') }}</div>
                    <v-switch v-model="buyViaBid" hide-details density="compact" inset color="var(--teal)" :label="t('endo.filters.viaBuyOrder')" class="an-toggle an-set__switch" @update:model-value="onBuyViaBidChange"></v-switch>
                    <div class="an-set__help">{{ t('endo.filters.buyInHelp') }}</div>
                  </div>
                </div>

                <div class="an-adv__section">{{ t('endo.filters.filters') }}</div>
                <div class="an-adv__grid">
                  <v-text-field v-model.number="maxBuyIn" type="number" min="0" density="compact" hide-details clearable :label="t('endo.filters.maxBuyIn')" placeholder="50" persistent-placeholder class="an-adv__f"></v-text-field>
                  <v-text-field v-model.number="minProfit" type="number" min="0" density="compact" hide-details clearable :label="t('endo.filters.minProfit')" placeholder="10" persistent-placeholder class="an-adv__f"></v-text-field>
                  <v-text-field v-model.number="minEff" type="number" min="0" density="compact" hide-details clearable :label="t('endo.filters.minEff')" placeholder="5" persistent-placeholder class="an-adv__f"></v-text-field>
                  <v-text-field v-model.number="maxEndoFinish" type="number" min="0" density="compact" hide-details clearable :label="t('endo.filters.endoBudget')" placeholder="30000" persistent-placeholder class="an-adv__f"></v-text-field>
                  <v-text-field v-model.number="minVolume" type="number" min="0" density="compact" hide-details clearable :label="t('endo.filters.minVolume')" placeholder="10" persistent-placeholder class="an-adv__f"></v-text-field>
                </div>
                <div class="an-adv__chips">
                  <span class="an-adv__lbl">{{ t('endo.filters.rarity') }}</span>
                  <v-chip-group v-model="rarityFilter" multiple column class="an-cats" @update:model-value="onRarityChange" selected-class="an-chip--on">
                    <v-chip v-for="r in rarityOptions" :key="r" :value="r" role="button" :aria-pressed="rarityFilter.includes(r)" size="small" filter>{{ rarityLabel(r) }}</v-chip>
                  </v-chip-group>
                </div>
                <div class="an-toggles">
                  <v-switch v-model="partialOnly" hide-details density="compact" inset color="var(--teal)" :label="t('endo.filters.partialOnly')" class="an-toggle" @update:model-value="onPartialOnlyChange"></v-switch>
                  <v-switch v-model="hideThin" hide-details density="compact" inset color="var(--teal)" :label="t('endo.filters.hideThin')" class="an-toggle" @update:model-value="onHideThinChange"></v-switch>
                  <v-btn variant="text" size="x-small" color="var(--ash)" @click="resetFlipFilters">{{ t('endo.filters.reset') }}</v-btn>
                </div>
              </div>
            </v-expand-transition>

            <div class="an-filter-facets">
              <div class="an-filter-facet">
                <span class="an-filter-facet__label">{{ t('endo.filters.maxRank') }}</span>
                <v-chip-group v-model="flipCat" mandatory column class="an-cats" role="group" :aria-label="t('endo.filters.maxRank')" @update:model-value="onFlipCatChange" selected-class="an-chip--on">
                  <v-chip v-for="c in flipCatOptions" :key="c" :value="c" role="button" :aria-pressed="flipCat === c" size="small">{{ flipCatLabel(c) }}</v-chip>
                </v-chip-group>
              </div>
              <div class="an-filter-facet">
                <span class="an-filter-facet__label">{{ t('endo.filters.modType') }}</span>
                <v-chip-group v-model="modTypeFilter" multiple column class="an-cats" role="group" :aria-label="t('endo.filters.modType')" @update:model-value="onModTypeChange" selected-class="an-chip--on">
                  <v-chip v-for="type in modTypeOptions" :key="type" :value="type" role="button" :aria-pressed="modTypeFilter.includes(type)" size="small" filter>{{ modTypeLabel(type) }}</v-chip>
                </v-chip-group>
              </div>
              <div class="an-filter-facet">
                <span class="an-filter-facet__label">{{ t('endo.filters.syndicate') }}</span>
                <v-chip-group v-model="syndicateFilter" multiple column class="an-cats" role="group" :aria-label="t('endo.filters.syndicate')" @update:model-value="onSyndicateChange" selected-class="an-chip--on">
                  <v-chip v-for="syndicate in syndicateOptions" :key="syndicate" :value="syndicate" role="button" :aria-pressed="syndicateFilter.includes(syndicate)" size="small" filter>{{ syndicate }}</v-chip>
                </v-chip-group>
              </div>
            </div>
            <div class="an-count">{{ t('endo.flip.count', { n: flipFiltered.length }, flipFiltered.length) }}<span v-if="hiddenThin && hideThin" class="an-hidden">{{ t('endo.flip.thinHidden', { n: hiddenThin }) }}</span></div>
          </section>

          <v-alert v-if="loadError" type="error" density="compact" class="ma-4">
            {{ t('endo.flip.loadError') }}
          </v-alert>
          <div v-else-if="!flipRows.length" class="an-empty">{{ t('endo.flip.emptyNoData') }}</div>
          <div v-else-if="!flipFiltered.length" class="an-empty">{{ t('endo.flip.emptyNoMatch') }}</div>

          <!-- Desktop table -->
          <div v-else-if="!isMobile" class="an-tablewrap">
            <table class="an-table">
              <thead>
                <tr>
                  <SortTh class="col-name" :dir="flipSortBy === 'name' ? flipSortDir : null" @sort="sortFlip('name')">{{ t('endo.table.mod') }}</SortTh>
                  <SortTh class="grp-a" :dir="flipSortBy === 'buyat' ? flipSortDir : null" @sort="sortFlip('buyat')">{{ t('endo.table.buyAt') }}</SortTh>
                  <SortTh class="grp-b" :dir="flipSortBy === 'sell' ? flipSortDir : null" @sort="sortFlip('sell')">{{ t('endo.table.sellMaxed') }}</SortTh>
                  <SortTh :dir="flipSortBy === 'profit' ? flipSortDir : null" @sort="sortFlip('profit')">{{ t('endo.table.profit') }}</SortTh>
                  <SortTh :dir="flipSortBy === 'endo' ? flipSortDir : null" @sort="sortFlip('endo')">{{ t('endo.table.endo') }}</SortTh>
                  <SortTh :dir="flipSortBy === 'eff' ? flipSortDir : null" @sort="sortFlip('eff')">{{ t('endo.table.platPer1k') }}</SortTh>
                  <SortTh :dir="flipSortBy === 'volume' ? flipSortDir : null" @sort="sortFlip('volume')">{{ t('endo.table.demand') }}</SortTh>
                  <td class="col-act"></td>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in flipPaged" :key="row.url_name" :class="{ 'is-top': row.url_name === topFlipUrl }">
                  <td class="col-name">
                    <a class="an-name" :href="mkt(row.url_name)" target="_blank" rel="noopener" @click="trackMarket(row.item_name, 'table')">
                      <img class="an-thumb" :src="itemThumb({ urlName: row.url_name, itemName: row.item_name, thumb: row.thumb })" alt="" loading="lazy" @error="onImgError" />
                      <span>
                        {{ localItemName(row) }}
                        <span v-if="row.url_name === topFlipUrl" class="an-badge">{{ t('endo.row.top') }}</span>
                        <small class="an-sub">{{ t('endo.row.modSub', { rarity: rarityLabel(row.eval.rarity), max: row.eval.maxRank, endo: fmtEndo(row.eval.endoToMax) }) }}</small>
                      </span>
                    </a>
                  </td>
                  <td class="grp-a an-num">
                    <b>{{ rankLabel(row.eval.best.rank) }}</b>
                    <small class="an-sub">{{ fmtPlat(row.eval.best.buyIn) }}p{{ buyViaBid ? t('endo.row.bidSuffix') : '' }}</small>
                    <small
                      v-if="showInstant(row)"
                      class="an-instant"
                      :class="{ 'is-loss': instantIsLoss(row) }"
                      :title="instantIsLoss(row)
                        ? t('endo.row.buyNowLossTitle', { n: fmtPlat(-row.eval.best.instantProfit), buyin: fmtPlat(row.eval.best.buyIn) })
                        : t('endo.row.buyNowOkTitle', { buyin: fmtPlat(row.eval.best.buyIn) })"
                    >
                      <i class="mdi v-icon notranslate" :class="instantIsLoss(row) ? 'mdi-alert' : 'mdi-flash'" style="font-size: 11px" aria-hidden="true" />
                      {{ t('endo.row.buyNow', { p: fmtPlat(instantAsk(row)) }) }}
                    </small>
                  </td>
                  <td class="grp-b an-num" :title="t('endo.row.sellTitle', { ask: fmtPlat(row.eval.maxedAsk), avg: fmtPlat(row.eval.maxedAvg), instant: fmtPlat(row.eval.maxedBid) })">
                    {{ fmtPlat(row.eval.maxedSell) }}p
                    <small class="an-sub">{{ t('endo.row.instant', { v: fmtPlat(row.eval.maxedBid) }) }}</small>
                  </td>
                  <td class="an-num up an-strong">+{{ fmtPlat(row.eval.best.profit) }}p</td>
                  <td class="an-num">
                    {{ fmtEndoK(row.eval.best.endoToFinish) }}
                    <small class="an-sub">{{ fmtEndoK(row.eval.best.creditsToFinish / 1000) }}k cr</small>
                  </td>
                  <td class="an-num an-strong">{{ fmtNum(row.eval.best.platPer1kEndo) }}</td>
                  <td>
                    <span class="an-demand" :class="row.eval.demand.cls" :title="t('endo.row.demandTitle', { pct: Math.round(row.eval.liquidity * 100), vol: fmtPlat(row.eval.maxedVolume) })">
                      <span class="an-demand__bar"><i :style="{ width: Math.round(row.eval.liquidity * 100) + '%' }"></i></span>
                      {{ fmtPlat(row.eval.maxedVolume) }}
                    </span>
                  </td>
                  <td class="col-act">
                    <a class="an-copy" :href="wikiHref(row.item_name)" target="_blank" rel="noopener" title="Warframe Wiki" @click="trackWiki(row.item_name)"><i class="mdi mdi-book-open-variant v-icon notranslate" style="font-size: 16px" aria-hidden="true" /></a>
                    <button class="an-copy" :title="t('endo.actions.whereDrops')" @click="openDrops(row)"><i class="mdi mdi-map-marker-radius-outline v-icon notranslate" style="font-size: 16px" aria-hidden="true" /></button>
                    <button class="an-copy" :class="{ 'is-copied': copiedKey === 'f:' + row.url_name, 'is-warn': showInstant(row) && instantIsLoss(row) }" :title="whisperTitle(row)" @click="copyFlipWhisper(row)">
                      <i class="mdi v-icon notranslate" :class="copiedKey === 'f:' + row.url_name ? 'mdi-check' : 'mdi-content-copy'" style="font-size: 16px" aria-hidden="true" />
                    </button>
                    <ManualCopy v-if="refused?.key === 'f:' + row.url_name" :key="refused.attempt" :value="refused.text" :label="t('endo.actions.copyWhisper')" />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <!-- Mobile cards -->
          <div v-else class="an-cards">
            <div v-for="row in flipPaged" :key="row.url_name" class="an-card" :class="{ 'is-top': row.url_name === topFlipUrl }">
              <a class="an-card__head" :href="mkt(row.url_name)" target="_blank" rel="noopener" @click="trackMarket(row.item_name, 'card')">
                <img class="an-thumb" :src="itemThumb({ urlName: row.url_name, itemName: row.item_name, thumb: row.thumb })" alt="" loading="lazy" @error="onImgError" />
                <div class="an-card__title">
                  <div class="an-card__name">{{ localItemName(row) }}<span v-if="row.url_name === topFlipUrl" class="an-badge">{{ t('endo.row.top') }}</span></div>
                  <small class="an-sub">{{ t('endo.row.modSub', { rarity: rarityLabel(row.eval.rarity), max: row.eval.maxRank, endo: fmtEndo(row.eval.endoToMax) }) }}</small>
                </div>
                <i class="mdi mdi-open-in-new v-icon notranslate v-icon--size-default" style="color: var(--teal)" aria-hidden="true" />
              </a>
              <div class="an-card__verdict">
                <span class="pill pill--good">{{ fmtNum(row.eval.best.platPer1kEndo) }} <b>{{ t('endo.card.platPer1k') }}</b></span>
                <span class="an-demand" :class="row.eval.demand.cls">
                  <span class="an-demand__bar"><i :style="{ width: Math.round(row.eval.liquidity * 100) + '%' }"></i></span>
                  {{ row.eval.demand.label }}
                </span>
              </div>
              <div class="an-card__blocks">
                <div class="an-block">
                  <div class="an-block__lbl">{{ t('endo.card.theFlip') }}</div>
                  <div class="an-block__row"><span>{{ t('endo.card.buy') }} {{ rankLabel(row.eval.best.rank) }}{{ buyViaBid ? t('endo.row.bidSuffix') : '' }}</span><b>{{ fmtPlat(row.eval.best.buyIn) }}p</b></div>
                  <div v-if="showInstant(row)" class="an-block__row an-block__row--instant"><span :class="{ 'is-loss': instantIsLoss(row) }">{{ t('endo.card.buyNow') }}</span><b :class="{ 'is-loss': instantIsLoss(row) }">{{ fmtPlat(instantAsk(row)) }}p</b></div>
                  <div class="an-block__row"><span>{{ t('endo.card.sellMaxed') }}</span><b>{{ fmtPlat(row.eval.maxedSell) }}p</b></div>
                  <div class="an-block__row"><span>{{ t('endo.card.profit') }}</span><b class="up">+{{ fmtPlat(row.eval.best.profit) }}p</b></div>
                </div>
                <div class="an-block">
                  <div class="an-block__lbl">{{ t('endo.card.costToFinish') }}</div>
                  <div class="an-block__row"><span>{{ t('endo.card.endo') }}</span><b>{{ fmtEndo(row.eval.best.endoToFinish) }}</b></div>
                  <div class="an-block__row"><span>{{ t('endo.card.credits') }}</span><b>{{ fmtEndo(row.eval.best.creditsToFinish) }}</b></div>
                  <div class="an-block__row"><span>{{ t('endo.card.maxedVol') }}</span><b>{{ fmtPlat(row.eval.maxedVolume) }}</b></div>
                </div>
              </div>
              <div class="an-card__acts">
                <a class="an-copy" :href="wikiHref(row.item_name)" target="_blank" rel="noopener" aria-label="Warframe Wiki" @click="trackWiki(row.item_name)"><i class="mdi mdi-book-open-variant v-icon notranslate" style="font-size: 16px" aria-hidden="true" /></a>
                <button class="an-copy" :aria-label="t('endo.actions.whereDrops')" @click="openDrops(row)"><i class="mdi mdi-map-marker-radius-outline v-icon notranslate" style="font-size: 16px" aria-hidden="true" /></button>
                <button class="an-copybtn" :class="{ 'is-copied': copiedKey === 'f:' + row.url_name, 'is-warn': showInstant(row) && instantIsLoss(row) }" :title="whisperTitle(row)" @click="copyFlipWhisper(row)">
                  <i class="mdi v-icon notranslate" :class="copiedKey === 'f:' + row.url_name ? 'mdi-check' : 'mdi-content-copy'" style="font-size: 16px" aria-hidden="true" />
                  {{ copiedKey === 'f:' + row.url_name ? t('endo.actions.copiedWhisper') : t('endo.actions.copyWhisper') }}
                </button>
                <ManualCopy v-if="refused?.key === 'f:' + row.url_name" :key="refused.attempt" :value="refused.text" :label="t('endo.actions.copyWhisper')" />
              </div>
            </div>
          </div>

          <div v-if="flipFiltered.length > perPage" class="an-pager">
            <v-pagination v-model="page" :length="flipPageCount" :total-visible="$vuetify.display.xs ? 3 : isMobile ? 5 : 9" color="var(--gold)" @update:model-value="onPageChange"></v-pagination>
          </div>
        </template>

        <!-- ============ DIRECTION B: ENDO SOURCES ============ -->
        <template v-else>
          <div class="an-stats">
            <div class="an-stat">
              <div class="an-stat__num">{{ sourceStats.total }}</div>
              <div class="an-stat__lbl">{{ t('endo.srcStats.sources') }}</div>
            </div>
            <div class="an-stat">
              <div class="an-stat__num is-good">{{ fmtNum(sourceStats.best) }}</div>
              <div class="an-stat__lbl">{{ t('endo.srcStats.bestRate') }}</div>
            </div>
            <div class="an-stat">
              <div class="an-stat__num is-gold">{{ fmtNum(sourceStats.bestSculpt) }}</div>
              <div class="an-stat__lbl">{{ t('endo.srcStats.bestSculpt') }}</div>
            </div>
            <div class="an-stat">
              <div class="an-stat__num is-alt">{{ fmtNum(sourceStats.bestMod) }}</div>
              <div class="an-stat__lbl">{{ t('endo.srcStats.bestMod') }}</div>
            </div>
          </div>

          <section class="an-filters">
            <div class="an-filters__row">
              <v-text-field v-model="sourceSearch" density="compact" hide-details clearable prepend-inner-icon="mdi-magnify" :label="t('endo.sources.searchSource')" placeholder="Vallis" persistent-placeholder class="an-search"></v-text-field>
              <div class="an-sortctl">
                <v-select v-model="srcSortBy" :items="sourceSortOptions" item-title="text" item-value="value" density="compact" hide-details :label="t('endo.filters.sortBy')" class="an-field" style="flex:1 1 190px" @update:model-value="onSrcSortSelect"></v-select>
                <v-btn :icon="srcSortDir === 'desc' ? 'mdi-sort-descending' : 'mdi-sort-ascending'" size="small" variant="tonal" color="var(--gold)" :title="srcSortDir === 'desc' ? t('endo.filters.descending') : t('endo.filters.ascending')" @click="toggleSrcSortDir"></v-btn>
              </div>
              <v-text-field v-model.number="minEpp" type="number" min="0" density="compact" hide-details clearable :label="t('endo.sources.minEpp')" placeholder="100" persistent-placeholder class="an-field" style="flex:0 1 150px"></v-text-field>
              <v-text-field v-model.number="maxCost" type="number" min="0" density="compact" hide-details clearable :label="t('endo.sources.maxCost')" placeholder="20" persistent-placeholder class="an-field" style="flex:0 1 140px"></v-text-field>
            </div>
            <v-chip-group v-model="sourceKind" mandatory column class="an-cats" @update:model-value="onSourceKindChange" selected-class="an-chip--on">
              <v-chip v-for="c in sourceKindOptions" :key="c" :value="c" role="button" :aria-pressed="sourceKind === c" size="small">{{ srcKindLabel(c) }}</v-chip>
            </v-chip-group>
            <div class="an-count">{{ t('endo.sources.count', { n: sourceFiltered.length }, sourceFiltered.length) }}</div>
          </section>

          <div v-if="!sourceRows.length" class="an-empty">{{ t('endo.sources.emptyNoData') }}</div>
          <div v-else-if="!sourceFiltered.length" class="an-empty">{{ t('endo.sources.emptyNoMatch') }}</div>

          <div v-else-if="!isMobile" class="an-tablewrap">
            <table class="an-table">
              <thead>
                <tr>
                  <SortTh class="col-name" :dir="srcSortBy === 'name' ? srcSortDir : null" @sort="sortSrc('name')">{{ t('endo.table.source') }}</SortTh>
                  <SortTh class="grp-a" :dir="srcSortBy === 'endo' ? srcSortDir : null" @sort="sortSrc('endo')">{{ t('endo.table.endo') }}</SortTh>
                  <SortTh class="grp-b" :dir="srcSortBy === 'cost' ? srcSortDir : null" @sort="sortSrc('cost')">{{ t('endo.table.cost') }}</SortTh>
                  <SortTh :dir="srcSortBy === 'rate' ? srcSortDir : null" @sort="sortSrc('rate')">{{ t('endo.table.endoPerPlat') }}</SortTh>
                  <SortTh :dir="srcSortBy === 'volume' ? srcSortDir : null" @sort="sortSrc('volume')">{{ t('endo.table.vol') }}</SortTh>
                  <td class="col-act"></td>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in sourcePaged" :key="row.kind + row.name" :class="{ 'is-top': row === topSource }">
                  <td class="col-name">
                    <a class="an-name" :href="row.link" target="_blank" rel="noopener" @click="trackSourceOpen(row, 'table')">
                      <span class="an-kind" :class="'kind--' + row.kind">{{ kindBadge(row.kind) }}</span>
                      <span>
                        {{ row.name }}
                        <span v-if="row === topSource" class="an-badge">{{ t('endo.row.top') }}</span>
                        <small class="an-sub">{{ row.sub }}</small>
                      </span>
                    </a>
                  </td>
                  <td class="grp-a an-num">{{ fmtEndo(row.endo) }}</td>
                  <td class="grp-b an-num">{{ fmtPlat(row.plat) }}p</td>
                  <td class="an-num an-strong">{{ fmtNum(row.endoPerPlat) }}</td>
                  <td class="an-num">{{ row.volume != null ? fmtPlat(row.volume) : '—' }}</td>
                  <td class="col-act">
                    <a class="an-copy" :href="row.link" target="_blank" rel="noopener" :title="t('endo.actions.openMarket')" @click="trackSourceOpen(row, 'action')"><i class="mdi mdi-open-in-new v-icon notranslate" style="font-size: 16px" aria-hidden="true" /></a>
                    <button class="an-copy" :class="{ 'is-copied': copiedKey === 's:' + row.kind + row.name }" :title="t('endo.actions.copyWtbShort')" @click="copySourceWhisper(row)">
                      <i class="mdi v-icon notranslate" :class="copiedKey === 's:' + row.kind + row.name ? 'mdi-check' : 'mdi-content-copy'" style="font-size: 16px" aria-hidden="true" />
                    </button>
                    <ManualCopy v-if="refused?.key === 's:' + row.kind + row.name" :key="refused.attempt" :value="refused.text" :label="t('endo.actions.copyWhisper')" />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div v-else class="an-cards">
            <div v-for="row in sourcePaged" :key="row.kind + row.name" class="an-card" :class="{ 'is-top': row === topSource }">
              <a class="an-card__head" :href="row.link" target="_blank" rel="noopener" @click="trackSourceOpen(row, 'card')">
                <span class="an-kind" :class="'kind--' + row.kind">{{ kindBadge(row.kind) }}</span>
                <div class="an-card__title">
                  <div class="an-card__name">{{ row.name }}<span v-if="row === topSource" class="an-badge">{{ t('endo.row.top') }}</span></div>
                  <small class="an-sub">{{ row.sub }}</small>
                </div>
                <i class="mdi mdi-open-in-new v-icon notranslate v-icon--size-default" style="color: var(--teal)" aria-hidden="true" />
              </a>
              <div class="an-card__blocks">
                <div class="an-block">
                  <div class="an-block__lbl">{{ t('endo.card.endoPerPlat') }}</div>
                  <div class="an-block__row"><span>{{ t('endo.card.rate') }}</span><b class="up">{{ fmtNum(row.endoPerPlat) }}</b></div>
                  <div class="an-block__row"><span>{{ t('endo.card.endo') }}</span><b>{{ fmtEndo(row.endo) }}</b></div>
                  <div class="an-block__row"><span>{{ t('endo.card.cost') }}</span><b>{{ fmtPlat(row.plat) }}p</b></div>
                </div>
              </div>
              <button class="an-copybtn" :class="{ 'is-copied': copiedKey === 's:' + row.kind + row.name }" @click="copySourceWhisper(row)">
                <i class="mdi v-icon notranslate" :class="copiedKey === 's:' + row.kind + row.name ? 'mdi-check' : 'mdi-content-copy'" style="font-size: 16px" aria-hidden="true" />
                {{ copiedKey === 's:' + row.kind + row.name ? t('endo.actions.copiedWhisper') : t('endo.actions.copyWhisper') }}
              </button>
              <ManualCopy v-if="refused?.key === 's:' + row.kind + row.name" :key="refused.attempt" :value="refused.text" :label="t('endo.actions.copyWhisper')" />
            </div>
          </div>

          <div v-if="sourceFiltered.length > perPage" class="an-pager">
            <v-pagination v-model="page" :length="sourcePageCount" :total-visible="$vuetify.display.xs ? 3 : isMobile ? 5 : 9" color="var(--gold)" @update:model-value="onPageChange"></v-pagination>
          </div>
        </template>
      </MarketTool>
    </div>

    <client-only>
      <v-alert class="an-disclaimer" color="blue-darken-4" type="info" density="compact">
        <template v-if="direction === 'flip'">
          <i18n-t keypath="endo.disclaimer.flip" tag="span">
            <template #formula><b>{{ t('endo.disclaimer.formula') }}</b></template>
            <template #avg><b>{{ t('endo.disclaimer.avg') }}</b></template>
          </i18n-t>
          {{ t('disclaimer') }}
        </template>
        <template v-else>
          {{ t('endo.disclaimer.sources') }} {{ t('disclaimer') }}
        </template>
      </v-alert>

      <DropLocationsDialog v-model="dropsDialog" :item-name="dropsItem" :thumb="dropsThumb" />

      <AdFreeNote />
    </client-only>
  </div>
</template>

<script setup lang="ts">
import { fetchMarketData } from '~/utils/market-fetch'
import { formatRelativeTime, parseRecordedTimestamp } from '~/utils/relative-time'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useDisplay } from 'vuetify'
import { useItemsStore } from '~/stores/items'
import {
  evalFlip,
  hasFlip,
  isEndoRankableMod,
  modAsEndoSource,
  endoPerPlat,
  buyWhisper,
  itemUrl,
  SCULPTURE_ENDO,
  fmtEndo,
  fmtEndoK,
  fmtNum,
  type EndoFlipRow,
  type EndoSourceRow,
  type FlipEval,
  type SellBasis,
} from '~/composables/useEndoValue'
import { fmtPlat } from '~/composables/marketFormat'
import { SYNDICATE_ORDER, syndicatesForMod } from '~/data/modSyndicates'

const apiBase = useApiBase()
const { t, te, locale } = useI18n()
// The app's MarketFreshnessNotice owns this serialized clock and its minute timer.
const marketClock = useState<number>('market-freshness-clock', () => Date.now())
const localePath = useLocalePath()
const { localItemName } = useLocalizedName()
const { itemThumb, THUMB_PLACEHOLDER } = useItemThumb()

// --- i18n label helpers for dynamic values whose English form is also the
// filter/compare key. Keep the value; translate only the display. ---
function rarityLabel(r: string): string {
  const key = 'endo.rarity.' + r
  return te(key) ? t(key) : r
}
const FLIP_CAT_KEY: Record<string, string> = {
  All: 'all',
  'Rank 10': 'rank10',
  'Rank 8': 'rank8',
  'Rank 5': 'rank5',
  'Rank ≤3': 'rankLe3',
}
function flipCatLabel(c: string): string {
  const k = FLIP_CAT_KEY[c]
  return k ? t('endo.flipCat.' + k) : c
}
const MOD_TYPE_KEY: Record<string, string> = {
  Augment: 'augment',
  Syndicate: 'syndicate',
  Aura: 'aura',
  Stance: 'stance',
  'Primed/Umbral/Archon': 'special',
}
function modTypeLabel(type: string): string {
  const key = MOD_TYPE_KEY[type]
  return key ? t('endo.modType.' + key) : type
}
function srcKindLabel(c: string): string {
  if (c === 'All') return t('endo.kind.all')
  if (c === 'Sculpture') return t('endo.kind.sculpture')
  return c // Riven / Mod kept
}
function kindBadge(k: string): string {
  return k === 'sculpture' ? t('endo.kind.sculpture') : k // riven / mod kept
}

const { mobile } = useDisplay()
const isMobile = computed(() => mobile.value)
const store = useItemsStore()

const { data: flipData, failed: loadError, ready: flipReady, arrived: flipArrived, retry } = useLateData(() =>
  fetchMarketData<{ mods: EndoFlipRow[] }>(`${apiBase}/endo_flip`),
)
const { data: rivenData, settled: rivensSettled, arrived: rivensArrived } = useLateData(() =>
  fetchMarketData<any[]>(`${apiBase}/rivens`),
)
await Promise.all([flipArrived, rivensArrived])
// The sources take the sculptures from the catalogue.
const ready = computed(() => flipReady.value && rivensSettled.value && store.settled)

// ---- shared UI state ----
const direction = ref<'flip' | 'sources'>('flip')
const page = ref(1)
const perPage = 25
const { copiedKey, refused, copyMessage, resetCopy } = useCopyMessage()

// Drop-locations popup (reuses the shared dialog + WFCD drop data; the dialog
// also surfaces the mod's Warframe-wiki link).
const dropsDialog = ref(false)
const dropsItem = ref('')
const dropsThumb = ref('')
function openDrops(row: { item_name: string; thumb?: string }) {
  dropsItem.value = row.item_name
  dropsThumb.value = row.thumb || ''
  dropsDialog.value = true
  trackDialog('drop_locations', { item_name: row.item_name })
}
function wikiHref(name: string): string {
  return itemWikiUrl(name)
}

// --- Buy-in vs instant-buy reconciliation -----------------------------------
// In buy-order mode the "Buy @" price is the modeled BID (post an order, wait),
// but the copy-WTB whisper buys INSTANTLY at the seller's ask — a higher, and
// sometimes loss-making, price. These helpers surface that gap so the two
// numbers never silently contradict, and the disclaimer/toggle explain the fix
// (turn "Via buy order" off to price every flip at the instant ask).
function instantAsk(row: FlipRowEval): number {
  return Number(row.eval.best.ask) || 0
}
// Show the instant price beside the buy-in only when it's a distinct, higher
// number (buy-order mode with a bid below the ask).
function showInstant(row: FlipRowEval): boolean {
  return buyViaBid.value && instantAsk(row) > row.eval.best.buyIn + 0.5
}
// Buying instantly at the ask is a net loss (the copy-whisper would cost you).
function instantIsLoss(row: FlipRowEval): boolean {
  return row.eval.best.instantProfit <= 0
}
// Tooltip for the copy-WTB button: it's the INSTANT ask price, flagged when that
// differs from — or loses against — the modeled buy-order buy-in.
function whisperTitle(row: FlipRowEval): string {
  const b = row.eval.best
  const price = fmtPlat(b.ask || b.buyIn)
  const to = b.askUser ? t('endo.actions.toUser', { user: b.askUser }) : ''
  const parts = [t('endo.actions.copyWtbInstant', { price, to })]
  if (showInstant(row)) {
    parts.push(t('endo.actions.modeledBuyIn', { buyin: fmtPlat(b.buyIn) }))
    if (instantIsLoss(row)) parts.push(t('endo.actions.instantLoss', { n: fmtPlat(-b.instantProfit) }))
  }
  return parts.join(' · ')
}

type Dir = 'asc' | 'desc'
function sortBy<T>(list: T[], acc: (r: T) => number | string, dir: Dir): T[] {
  const sign = dir === 'asc' ? 1 : -1
  return list.slice().sort((a, b) => {
    const va = acc(a)
    const vb = acc(b)
    if (typeof va === 'string' || typeof vb === 'string') return sign * String(va).localeCompare(String(vb))
    return sign * ((va as number) - (vb as number))
  })
}
// ---- Direction A: mod flip ----
const search = ref('')
const minVolume = ref<number | null>(50)
const flipCat = ref('All')
const flipSortBy = ref('eff')
const flipSortDir = ref<Dir>('desc')
const showAdv = ref(false)
// pricing model
const sellBasis = ref<SellBasis>('ask')
const buyViaBid = ref(true)
// advanced filters
const maxBuyIn = ref<number | null>(null)
const minProfit = ref<number | null>(null)
const minEff = ref<number | null>(null)
const maxEndoFinish = ref<number | null>(null)
const rarityFilter = ref<string[]>([])
const modTypeFilter = ref<string[]>([])
const syndicateFilter = ref<string[]>([])
const partialOnly = ref(false)
const hideThin = ref(true)

const flipSortOptions = computed(() => [
  { text: t('endo.sortFlip.eff'), value: 'eff' },
  { text: t('endo.sortFlip.profit'), value: 'profit' },
  { text: t('endo.sortFlip.endo'), value: 'endo' },
  { text: t('endo.sortFlip.buyat'), value: 'buyat' },
  { text: t('endo.sortFlip.sell'), value: 'sell' },
  { text: t('endo.sortFlip.volume'), value: 'volume' },
  { text: t('endo.sortFlip.name'), value: 'name' },
])
const rarityOptions = ['Common', 'Uncommon', 'Rare', 'Legendary']

interface FlipRowEval extends EndoFlipRow {
  eval: FlipEval & { best: NonNullable<FlipEval['best']> }
}
// Re-evaluated whenever the pricing model (sell basis / buy mode) changes.
const flipRows = computed<FlipRowEval[]>(() => {
  const rows = flipData.value?.mods ?? []
  const opts = { buyViaBid: buyViaBid.value, sellBasis: sellBasis.value }
  const out: FlipRowEval[] = []
  for (const r of rows) {
    // Requiem/Kuva mods rank via murmurs, not endo — never a valid flip.
    if (!isEndoRankableMod(r.url_name, r.tags)) continue
    const ev = evalFlip(r, opts)
    if (!hasFlip(ev)) continue
    out.push({ ...r, eval: ev as FlipRowEval['eval'] })
  }
  return out
})
// Liquid subset (traded in the last 48h) — used for the hero + headline stats so
// a zero-volume outlier (a lone stale ask) can't become the featured deal.
const liquidFlips = computed<FlipRowEval[]>(() => flipRows.value.filter((r) => r.eval.maxedVolume >= 1))

const flipAccessors: Record<string, (r: FlipRowEval) => number | string> = {
  name: (r) => r.item_name.toLowerCase(),
  buyat: (r) => r.eval.best.buyIn,
  sell: (r) => r.eval.maxedSell,
  profit: (r) => r.eval.best.profit,
  endo: (r) => r.eval.best.endoToFinish,
  eff: (r) => r.eval.best.platPer1kEndo,
  volume: (r) => r.eval.maxedVolume,
}
function sortFlip(key: string) {
  if (flipSortBy.value === key) flipSortDir.value = flipSortDir.value === 'asc' ? 'desc' : 'asc'
  else {
    flipSortBy.value = key
    flipSortDir.value = key === 'name' ? 'asc' : 'desc'
  }
  trackSortChange('flip', key, flipSortDir.value)
}

function flipCategory(row: FlipRowEval): string {
  const mr = row.eval.maxRank
  if (mr >= 10) return 'Rank 10'
  if (mr >= 8) return 'Rank 8'
  if (mr >= 5) return 'Rank 5'
  return 'Rank ≤3'
}
const FLIP_RANKS = ['Rank 10', 'Rank 8', 'Rank 5', 'Rank ≤3']
const flipCatOptions = computed<string[]>(() => {
  const present = new Set<string>()
  for (const r of flipRows.value) present.add(flipCategory(r))
  return ['All', ...FLIP_RANKS.filter((c) => present.has(c))]
})
const MOD_TYPE_ORDER = ['Augment', 'Syndicate', 'Aura', 'Stance', 'Primed/Umbral/Archon'] as const
const modTypeOptions = MOD_TYPE_ORDER
const syndicateOptions = SYNDICATE_ORDER
function matchesModType(row: EndoFlipRow, type: string): boolean {
  const tags = new Set((row.tags || []).map((tag) => String(tag || '').toLowerCase()))
  if (type === 'Augment') return tags.has('augment')
  if (type === 'Syndicate') return tags.has('syndicate')
  if (type === 'Aura') return tags.has('aura')
  if (type === 'Stance') return tags.has('stance')
  if (type === 'Primed/Umbral/Archon') {
    return tags.has('archon') || /^(primed|umbral|archon)\b/i.test(row.item_name || '')
  }
  return false
}
function resetFlipFilters() {
  // The reset rewrites the filter refs at once; report it as the single action
  // it is instead of letting every field watcher emit its own filter_apply.
  suppressFilterEvents = true
  search.value = ''
  minVolume.value = 50
  maxBuyIn.value = null
  minProfit.value = null
  minEff.value = null
  maxEndoFinish.value = null
  rarityFilter.value = []
  modTypeFilter.value = []
  syndicateFilter.value = []
  partialOnly.value = false
  flipCat.value = 'All'
  trackAction('filters_reset')
  armCalc()
  nextTick(() => {
    suppressFilterEvents = false
  })
}

const flipFiltered = computed<FlipRowEval[]>(() => {
  const q = (search.value || '').trim().toLowerCase()
  const minV = Number(minVolume.value) || 0
  const raritySet = new Set(rarityFilter.value.map((x) => x.toLowerCase()))
  const modTypes = new Set(modTypeFilter.value)
  const syndicates = new Set(syndicateFilter.value)
  const list = flipRows.value.filter((r) => {
    const b = r.eval.best
    if (q && !(r.item_name.toLowerCase().includes(q) || localItemName(r).toLowerCase().includes(q))) return false
    if (flipCat.value !== 'All' && flipCategory(r) !== flipCat.value) return false
    if (modTypes.size && !Array.from(modTypes).some((type) => matchesModType(r, type))) return false
    if (syndicates.size && !syndicatesForMod(r.item_name).some((syndicate) => syndicates.has(syndicate))) return false
    if (r.eval.maxedVolume < minV) return false
    if (hideThin.value && r.eval.maxedVolume < 1) return false
    if (maxBuyIn.value != null && b.buyIn > maxBuyIn.value) return false
    if (minProfit.value != null && b.profit < minProfit.value) return false
    if (minEff.value != null && b.platPer1kEndo < minEff.value) return false
    if (maxEndoFinish.value != null && b.endoToFinish > maxEndoFinish.value) return false
    if (partialOnly.value && b.rank <= 0) return false
    if (raritySet.size && !raritySet.has((r.eval.rarity || '').toLowerCase())) return false
    return true
  })
  return sortBy(list, flipAccessors[flipSortBy.value] ?? flipAccessors.eff!, flipSortDir.value)
})
const hiddenThin = computed<number>(() =>
  hideThin.value ? flipRows.value.filter((r) => r.eval.maxedVolume < 1).length : 0,
)
const flipPageCount = computed(() => Math.max(1, Math.ceil(flipFiltered.value.length / perPage)))
const flipPaged = computed<FlipRowEval[]>(() => {
  const start = (page.value - 1) * perPage
  return flipFiltered.value.slice(start, start + perPage)
})
const topFlip = computed<FlipRowEval | null>(() => {
  let best: FlipRowEval | null = null
  for (const r of liquidFlips.value) if (!best || r.eval.best.platPer1kEndo > best.eval.best.platPer1kEndo) best = r
  return best
})
const topFlipUrl = computed<string>(() => {
  let best: FlipRowEval | null = null
  for (const r of flipFiltered.value) if (!best || r.eval.best.platPer1kEndo > best.eval.best.platPer1kEndo) best = r
  return best ? best.url_name : ''
})
const flipStats = computed(() => {
  const list = flipRows.value
  // Headline "best" figures use the liquid subset so a zero-volume ask outlier
  // never becomes the advertised number.
  const liq = liquidFlips.value
  const effs = liq.map((r) => r.eval.best.platPer1kEndo)
  return {
    total: list.length,
    best: effs.length ? Math.max(...effs) : 0,
    topProfit: liq.length ? Math.max(...liq.map((r) => r.eval.best.profit)) : 0,
    partial: list.filter((r) => r.eval.best.rank > 0).length,
  }
})

// Freshness: newest order-book snapshot across all mods.
const updatedLabel = computed<string>(() => {
  let newest: number | null = null
  for (const r of flipData.value?.mods ?? []) {
    const timestamp = parseRecordedTimestamp(r.flip?.updatedAt, marketClock.value)
    if (timestamp !== null && (newest === null || timestamp > newest)) newest = timestamp
  }
  return newest === null ? '' : formatRelativeTime(newest, marketClock.value, locale.value)
})

// ---- Direction B: endo sources ----
const sourceSearch = ref('')
const sourceKind = ref('All')
const srcSortBy = ref('rate')
const srcSortDir = ref<Dir>('desc')
const minEpp = ref<number | null>(null)
const maxCost = ref<number | null>(null)
const sourceSortOptions = computed(() => [
  { text: t('endo.sortSrc.rate'), value: 'rate' },
  { text: t('endo.sortSrc.endo'), value: 'endo' },
  { text: t('endo.sortSrc.cost'), value: 'cost' },
  { text: t('endo.sortSrc.volume'), value: 'volume' },
  { text: t('endo.sortSrc.name'), value: 'name' },
])
const sourceKindOptions = ['All', 'Sculpture', 'Riven', 'Mod']
const srcAccessors: Record<string, (r: EndoSourceRow) => number | string> = {
  rate: (r) => r.endoPerPlat,
  endo: (r) => r.endo,
  cost: (r) => r.plat,
  volume: (r) => r.volume ?? -1,
  name: (r) => r.name.toLowerCase(),
}
function sortSrc(key: string) {
  if (srcSortBy.value === key) srcSortDir.value = srcSortDir.value === 'asc' ? 'desc' : 'asc'
  else {
    srcSortBy.value = key
    srcSortDir.value = key === 'name' || key === 'cost' ? 'asc' : 'desc'
  }
  trackSortChange('sources', key, srcSortDir.value)
}

const sculptureSources = computed<EndoSourceRow[]>(() => {
  const out: EndoSourceRow[] = []
  for (const el of store.allItems as any[]) {
    if (!el?.item_name?.includes('Sculpture')) continue
    const key = (el.url_name || '').split('_')[1] ?? ''
    const endo = SCULPTURE_ENDO[key]
    if (!endo) continue
    const plat = Number(el.market?.sell) || Number(el.market?.sellAvg) || 0
    if (plat <= 0) continue
    out.push({
      kind: 'sculpture',
      name: el.item_name,
      url_name: el.url_name,
      thumb: el.thumb,
      link: itemUrl(el.url_name),
      whisper: buyWhisper(undefined, el.item_name, plat),
      endo,
      plat,
      endoPerPlat: endoPerPlat(endo, plat),
      volume: Number(el.market?.volume) || 0,
      liquidity: 1,
      sub: t('endo.sub.fullyStarred'),
    })
  }
  return out
})
const rivenSources = computed<EndoSourceRow[]>(() => {
  const out: EndoSourceRow[] = []
  for (const r of (rivenData.value as any[]) || []) {
    const it = r?.items || {}
    const endo = Number(it.endo) || 0
    const plat = Number(it.buyout_price) || 0
    if (endo <= 0 || plat <= 0) continue
    const name = `${r.item_name} ${it.item?.name ?? ''}`.trim()
    out.push({
      kind: 'riven',
      name,
      link: it.id ? `https://warframe.market/auction/${it.id}` : 'https://warframe.market/auctions',
      whisper: buyWhisper(undefined, name + ' (riven)', plat),
      endo,
      plat,
      endoPerPlat: Number(it.endoPerPlat) || endoPerPlat(endo, plat),
      liquidity: 1,
      sub: t('endo.sub.rerolls', { n: it.item?.re_rolls ?? 0 }, it.item?.re_rolls ?? 0),
    })
  }
  return out
})
const modSources = computed<EndoSourceRow[]>(() => {
  const rows = flipData.value?.mods ?? []
  const out: EndoSourceRow[] = []
  for (const r of rows) {
    if (!isEndoRankableMod(r.url_name, r.tags)) continue
    const s = modAsEndoSource(r)
    // Require real 48h liquidity so the average cost basis is trustworthy — this
    // keeps single-order noise off the leaderboard.
    if (s.plat > 0 && s.endo > 0 && (s.volume || 0) >= 3) out.push(s)
  }
  return out.sort((a, b) => b.endoPerPlat - a.endoPerPlat).slice(0, 25)
})
const sourceRows = computed<EndoSourceRow[]>(() => [
  ...sculptureSources.value,
  ...rivenSources.value,
  ...modSources.value,
])
const sourceFiltered = computed<EndoSourceRow[]>(() => {
  const q = (sourceSearch.value || '').trim().toLowerCase()
  const minR = Number(minEpp.value) || 0
  const maxC = maxCost.value != null ? Number(maxCost.value) : null
  const list = sourceRows.value.filter((r) => {
    if (q && !r.name.toLowerCase().includes(q)) return false
    if (sourceKind.value !== 'All' && r.kind !== sourceKind.value.toLowerCase()) return false
    if (minR && r.endoPerPlat < minR) return false
    if (maxC != null && r.plat > maxC) return false
    return true
  })
  return sortBy(list, srcAccessors[srcSortBy.value] ?? srcAccessors.rate!, srcSortDir.value)
})
const sourcePageCount = computed(() => Math.max(1, Math.ceil(sourceFiltered.value.length / perPage)))
const sourcePaged = computed<EndoSourceRow[]>(() => {
  const start = (page.value - 1) * perPage
  return sourceFiltered.value.slice(start, start + perPage)
})
const topSource = computed<EndoSourceRow | null>(() => {
  let best: EndoSourceRow | null = null
  for (const r of sourceFiltered.value) if (!best || r.endoPerPlat > best.endoPerPlat) best = r
  return best
})
const sourceStats = computed(() => {
  const all = sourceRows.value
  const rate = (arr: EndoSourceRow[]) => (arr.length ? Math.max(...arr.map((r) => r.endoPerPlat)) : 0)
  return {
    total: all.length,
    best: rate(all),
    bestSculpt: rate(sculptureSources.value),
    bestMod: rate(modSources.value),
  }
})

const shownRows = computed<unknown[]>(() => (direction.value === 'flip' ? flipFiltered : sourceFiltered).value)
usePageReset([shownRows, direction], page, computed(() => (direction.value === 'flip' ? flipPageCount : sourcePageCount).value))

// SSR-only crawlable snapshot for <SeoFallbackTable> (see that component for
// why). The page has two independent ledgers gated by `direction` (default
// 'flip', but a shared/bookmarked URL can hydrate it to 'sources' before this
// even runs) — mirror whichever one is actually active during SSR instead of
// hardcoding 'flip', so the fallback always matches the visible tab.
const fallbackNameLabel = computed(() => (direction.value === 'flip' ? t('endo.table.mod') : t('endo.table.source')))
const fallbackColumns = computed(() =>
  direction.value === 'flip'
    ? [t('endo.table.buyAt'), t('endo.table.sellMaxed'), t('endo.table.profit'), t('endo.table.platPer1k')]
    : [t('endo.table.endo'), t('endo.table.cost'), t('endo.table.endoPerPlat')],
)
function firstRows() {
  if (direction.value === 'flip') {
    return flipFiltered.value.slice(0, 40).map((row) => ({
      key: row.url_name,
      href: mkt(row.url_name),
      name: localItemName(row),
      cells: [
        fmtPlat(row.eval.best.buyIn) + 'p',
        fmtPlat(row.eval.maxedSell) + 'p',
        fmtPlat(row.eval.best.profit) + 'p',
        fmtNum(row.eval.best.platPer1kEndo),
      ],
    }))
  }
  return sourceFiltered.value.slice(0, 40).map((row) => ({
    key: row.kind + row.name,
    href: row.link,
    name: row.name,
    cells: [fmtEndo(row.endo), fmtPlat(row.plat) + 'p', fmtNum(row.endoPerPlat)],
  }))
}
/** Its first rows, or the message that says why there is none. */
const opening = useOpeningView('endo', () => ready.value, () => {
  const flip = direction.value === 'flip'
  const rows = firstRows()
  let empty = ''
  if (flip && loadError.value) empty = 'endo.flip.loadError'
  else if (!(flip ? flipRows : sourceRows).value.length) empty = flip ? 'endo.flip.emptyNoData' : 'endo.sources.emptyNoData'
  else if (!rows.length) empty = flip ? 'endo.flip.emptyNoMatch' : 'endo.sources.emptyNoMatch'
  return { empty, rows }
})

// ---- persist view / filters / sort in the URL query (survives reload) ----
const route = useRoute()
const router = useRouter()
type PType = 'str' | 'num' | 'bool' | 'csv'
const ORDER = ['asc', 'desc']
/** Address key, value, default, type and, for a choice, what it may be: anything else in a link is ignored. */
const QUERY_PARAMS: Array<[string, any, any, PType, readonly string[]?]> = [
  ['dir', direction, 'flip', 'str', ['flip', 'sources']],
  ['q', search, '', 'str'],
  ['sort', flipSortBy, 'eff', 'str', Object.keys(flipAccessors)],
  ['sdir', flipSortDir, 'desc', 'str', ORDER],
  ['cat', flipCat, 'All', 'str', ['All', ...FLIP_RANKS]],
  ['sell', sellBasis, 'ask', 'str', ['ask', 'instant', 'avg']],
  ['bid', buyViaBid, true, 'bool'],
  ['maxbuy', maxBuyIn, null, 'num'],
  ['minp', minProfit, null, 'num'],
  ['mineff', minEff, null, 'num'],
  ['maxendo', maxEndoFinish, null, 'num'],
  ['minvol', minVolume, 50, 'num'],
  ['rarity', rarityFilter, [], 'csv', rarityOptions],
  ['types', modTypeFilter, [], 'csv', modTypeOptions],
  ['syndicates', syndicateFilter, [], 'csv', syndicateOptions],
  ['partial', partialOnly, false, 'bool'],
  ['thin', hideThin, true, 'bool'],
  ['sq', sourceSearch, '', 'str'],
  ['kind', sourceKind, 'All', 'str', sourceKindOptions],
  ['ssort', srcSortBy, 'rate', 'str', Object.keys(srcAccessors)],
  ['ssdir', srcSortDir, 'desc', 'str', ORDER],
  ['minepp', minEpp, null, 'num'],
  ['maxcost', maxCost, null, 'num'],
]
const sameCsv = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i])
function hydrateFromQuery() {
  const q = route.query
  for (const [key, r, , type, choices] of QUERY_PARAMS) {
    const raw = q[key as string]
    if (raw == null) continue
    const v = Array.isArray(raw) ? raw[0] : raw
    if (v == null) continue
    // Older shared links used `cat` for special mod families. Keep those
    // bookmarks useful now that max rank and mod type are independent facets.
    if (key === 'cat') {
      const migrated = new Map([
        ['Aura', 'Aura'],
        ['Primed/Umbral', 'Primed/Umbral/Archon'],
      ]).get(v)
      if (migrated) {
        modTypeFilter.value = [migrated]
        continue
      }
    }
    const value = queryOption(v, type, choices)
    if (value !== undefined) r.value = value
  }
}
function buildQuery(): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, r, def, type] of QUERY_PARAMS) {
    const v = r.value
    if (type === 'str') { if (v && v !== def) out[key] = String(v) }
    else if (type === 'bool') { if (v !== def) out[key] = v ? '1' : '0' }
    else if (type === 'num') { if (v != null && v !== def && !Number.isNaN(v)) out[key] = String(v) }
    else if (type === 'csv') { if (Array.isArray(v) && v.length && !sameCsv(v, def)) out[key] = v.join(',') }
  }
  return out
}
let queryTimer: any = null
function writeQuery() {
  if (queryTimer) clearTimeout(queryTimer)
  queryTimer = setTimeout(() => {
    router.replace({ query: buildQuery() }).catch(() => {})
  }, 300)
}
hydrateFromQuery()
watch(buildQuery, writeQuery, { deep: true })
// A refused message left open takes the focus when its row is drawn again: drop it with the list it was in.
watch([buildQuery, page], resetCopy)

// ---- analytics -------------------------------------------------------------
// Reporting only: nothing below changes what the page computes or shows.
const { track, trackSearch, trackFilter, trackCalc, trackAction, trackDialog, trackMarketOpen, trackTradeCopy } =
  useAnalytics()

// `calc_run` must mean "the user re-priced the ledger", so it is armed by input
// handlers only — the catalogue poll feeds the same computeds every 2 minutes
// and would otherwise report a calculation nobody asked for. The delay both
// collapses a burst of typing/toggling into one event and lets the computeds
// settle, so `results_count` is the list the user actually ends up looking at.
let calcTimer: any = null
function armCalc() {
  if (calcTimer) clearTimeout(calcTimer)
  calcTimer = setTimeout(() => {
    trackCalc('endo_flip', {
      direction: direction.value,
      sell_basis: sellBasis.value,
      buy_via_bid: buyViaBid.value,
      results_count: direction.value === 'flip' ? flipFiltered.value.length : sourceFiltered.value.length,
    })
  }, 900)
}

// Text/number fields change on every keystroke; report the value the user
// settled on rather than the digits typed on the way there.
const fieldTimers: Record<string, any> = {}
let suppressFilterEvents = false
function trackNumberFilter(name: string, v: number | string | null | undefined) {
  // Drop any pending emit first: a reset must not let the value typed 200 ms
  // earlier land as its own filter_apply after the suppression window closes.
  if (fieldTimers[name]) clearTimeout(fieldTimers[name])
  if (suppressFilterEvents) return
  armCalc()
  // `type="number"` fields hand back the raw input string (and '' when emptied),
  // so coerce: filter_value is always a GA4 number or the literal 'cleared'.
  const n = v == null || v === '' ? NaN : Number(v)
  fieldTimers[name] = setTimeout(() => {
    trackFilter(name, Number.isFinite(n) ? n : 'cleared')
  }, 700)
}
function trackSearchDebounced(table: 'flip' | 'sources', term: string | null) {
  armCalc()
  if (fieldTimers[table]) clearTimeout(fieldTimers[table])
  const q = (term || '').trim()
  if (q.length < 2) return
  fieldTimers[table] = setTimeout(() => {
    trackSearch(q, table === 'flip' ? flipFiltered.value.length : sourceFiltered.value.length, { table })
  }, 700)
}

function onDirectionChange(v: any) {
  trackFilter('direction', String(v))
  armCalc()
}
function onSellBasisChange(v: any) {
  trackFilter('sell_basis', String(v))
  armCalc()
}
function onBuyViaBidChange(v: any) {
  trackFilter('buy_via_bid', !!v)
  armCalc()
}
function onPartialOnlyChange(v: any) {
  trackFilter('partial_only', !!v)
  armCalc()
}
function onHideThinChange(v: any) {
  trackFilter('hide_thin', !!v)
  armCalc()
}
function onRarityChange(v: any) {
  // Sorted so "Rare,Legendary" and "Legendary,Rare" are one value, not two:
  // click order would otherwise turn 15 combinations into 64 permutations.
  const picked: string[] = Array.isArray(v) ? [...v].sort() : []
  trackFilter('rarity', picked.length ? picked.join(',') : 'any')
  armCalc()
}
function revealDefaultHiddenFacetRows(picked: string[]) {
  // The default liquidity guard excludes the current augment and faction-mod
  // catalogue. Clear only that untouched default; explicit user thresholds
  // remain authoritative.
  if (picked.length && minVolume.value === 50 && hideThin.value) {
    suppressFilterEvents = true
    minVolume.value = 0
    hideThin.value = false
    nextTick(() => {
      suppressFilterEvents = false
    })
  }
}
function onModTypeChange(v: any) {
  // One facet is OR-matched: selecting Augment + Syndicate compares the union.
  const picked: string[] = Array.isArray(v) ? [...v].sort() : []
  revealDefaultHiddenFacetRows(picked)
  trackFilter('mod_type', picked.length ? picked.join(',') : 'any')
  armCalc()
}
function onSyndicateChange(v: any) {
  // Factions are also OR-matched so players can compare allied offerings.
  const picked: string[] = Array.isArray(v) ? [...v].sort() : []
  revealDefaultHiddenFacetRows(picked)
  trackFilter('syndicate', picked.length ? picked.join(',') : 'any')
  armCalc()
}
function onFlipCatChange(v: any) {
  trackFilter('category', String(v))
  armCalc()
}
function onSourceKindChange(v: any) {
  trackFilter('source_kind', String(v))
  armCalc()
}
function toggleAdv() {
  showAdv.value = !showAdv.value
  if (showAdv.value) trackAction('advanced_open')
}
// The page has two independent ledgers, so sort_change carries `table`; the
// trackSort() helper has no slot for it, hence the generic track().
function trackSortChange(table: 'flip' | 'sources', by: string, dir: Dir) {
  track('sort_change', { sort_by: by, sort_dir: dir, table })
}
function onFlipSortSelect(v: any) {
  trackSortChange('flip', String(v), flipSortDir.value)
}
function toggleFlipSortDir() {
  flipSortDir.value = flipSortDir.value === 'desc' ? 'asc' : 'desc'
  trackSortChange('flip', flipSortBy.value, flipSortDir.value)
}
function onSrcSortSelect(v: any) {
  trackSortChange('sources', String(v), srcSortDir.value)
}
function toggleSrcSortDir() {
  srcSortDir.value = srcSortDir.value === 'desc' ? 'asc' : 'desc'
  trackSortChange('sources', srcSortBy.value, srcSortDir.value)
}
function onPageChange(v: number) {
  trackAction('paginate', { page: v, table: direction.value === 'flip' ? 'flip' : 'sources' })
}
// Explicit market_open events: the delegated outbound-click listener sees the
// URL but not which mod/source row (or which surface) sent the user there.
function trackMarket(itemName: string, source: string) {
  trackMarketOpen(itemName, { source })
}
function trackSourceOpen(row: EndoSourceRow, source: string) {
  trackMarketOpen(row.name, { source, kind: row.kind })
}
function trackWiki(itemName: string) {
  trackAction('wiki_open', { item_name: itemName })
}
async function copyFlipWhisper(row: FlipRowEval) {
  const b = row.eval.best
  if (!await copyMessage('f:' + row.url_name, buyWhisper(b.askUser, row.item_name, b.ask || b.buyIn))) return
  trackTradeCopy(row.item_name, { side: 'wtb', price: b.ask || b.buyIn, rank: b.rank })
}
async function copySourceWhisper(row: EndoSourceRow) {
  if (!await copyMessage('s:' + row.kind + row.name, row.whisper)) return
  trackTradeCopy(row.name, { side: 'wtb', price: row.plat, kind: row.kind })
}

// Registered after hydrateFromQuery() so a shared or bookmarked URL does not
// replay its filters as if the visitor had just typed them.
watch(search, (v) => trackSearchDebounced('flip', v))
watch(sourceSearch, (v) => trackSearchDebounced('sources', v))
watch(maxBuyIn, (v) => trackNumberFilter('max_buy_in', v))
watch(minProfit, (v) => trackNumberFilter('min_profit', v))
watch(minEff, (v) => trackNumberFilter('min_eff', v))
watch(maxEndoFinish, (v) => trackNumberFilter('endo_budget', v))
watch(minVolume, (v) => trackNumberFilter('min_volume', v))
watch(minEpp, (v) => trackNumberFilter('min_endo_per_plat', v))
watch(maxCost, (v) => trackNumberFilter('max_cost', v))

// ---- helpers ----
function rankLabel(rank: number): string {
  return rank <= 0 ? t('endo.rank.unranked') : t('endo.rank.n', { n: rank })
}
function mkt(urlName: string): string {
  return itemUrl(urlName)
}
function onImgError(e: Event) {
  const img = e.target as HTMLImageElement | null
  if (!img || img.src === THUMB_PLACEHOLDER) return
  img.src = THUMB_PLACEHOLDER
}

function finishLoading(attempt = 0) {
  nextTick(() => {
    const el = document.getElementById('spinner-wrapper')
    if (el) el.style.display = 'none'
    else if (attempt < 20) finishLoading(attempt + 1)
  })
}
onMounted(() => {
  finishLoading()
})
</script>

<style scoped>
.an-dir {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 16px;
  margin: 4px 30px 18px;
}
.an-dir__right {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
}
.an-fresh {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.76rem;
  color: var(--ash);
}
.an-dir__toggle :deep(.v-btn-toggle) {
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 8px;
  overflow: hidden;
}
.an-dir__toggle :deep(.v-btn) {
  text-transform: none;
  letter-spacing: 0;
  font-weight: 600;
}
.endo-guide-link {
  color: var(--gold-ink);
  text-decoration: none;
  font-weight: 600;
  white-space: nowrap;
}
.endo-guide-link:hover {
  color: var(--gold-pale);
}
/* Mobile: the direction-toggle bar was space-between + wrap, which left the
   segmented toggle and the freshness/guide row ragged with a big gap. Stack
   them: full-width toggle on its own line, meta row beneath. */
@media (max-width: 640px) {
  .an-dir {
    justify-content: flex-start;
    gap: 8px 12px;
    margin: 2px 16px 12px;
  }
  .an-dir__toggle {
    flex: 1 1 100%;
  }
  .an-dir__toggle :deep(.v-btn-toggle) {
    display: flex;
    width: 100%;
  }
  .an-dir__toggle :deep(.v-btn) {
    flex: 1 1 0;
  }
  .an-dir__right {
    width: 100%;
    justify-content: space-between;
    gap: 10px;
  }
}
.an-sortctl {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1 1 240px;
  min-width: 200px;
}
.an-advbtn {
  color: var(--gold);
  flex: 0 0 auto;
}
.col-act {
  width: 1%;
  white-space: nowrap;
  text-align: right;
}
/* Copy / open buttons */
.an-copy {
  display: inline-grid;
  place-items: center;
  width: 30px;
  height: 30px;
  border-radius: 6px;
  border: 1px solid rgba(var(--teal-rgb), 0.3);
  color: var(--teal);
  background: transparent;
  cursor: pointer;
  transition: all 0.14s ease;
  margin-left: 4px;
  vertical-align: middle;
}
.an-copy:hover {
  color: var(--gold);
  border-color: rgba(var(--gold-rgb), 0.5);
  background: rgba(var(--gold-rgb), 0.08);
}
.an-copy.is-copied {
  color: var(--gain);
  border-color: rgba(var(--gain-rgb), 0.6);
}
/* Whisper button warns when buying instantly (the price it copies) is a loss. */
.an-copy.is-warn,
.an-copybtn.is-warn {
  color: var(--caution);
  border-color: rgba(224, 163, 90, 0.55);
}
/* Instant-buy price shown beside the modeled buy-order buy-in. */
.an-instant {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 0.75rem;
  color: var(--teal);
  letter-spacing: 0.02em;
  white-space: nowrap;
}
.an-instant.is-loss {
  color: var(--caution);
}
.an-instant .v-icon {
  opacity: 0.9;
}
/* Mobile flip block's "buy now" (instant) row: cyan by default, amber on loss. */
.an-block__row--instant b {
  color: var(--teal);
}
.an-block__row .is-loss {
  color: var(--caution) !important;
}
.an-set__help {
  font-size: 0.75rem;
  line-height: 1.35;
  color: var(--slate);
  max-width: 300px;
  margin-top: 2px;
}
/* Mobile card action row: wiki + drops icons beside the full-width copy button. */
/* A refused copy gets its own line, below the buttons. */
.col-act .manual-copy {
  display: block;
  margin-top: 6px;
}
.an-card__acts .manual-copy {
  flex: 1 0 100%;
}
.an-card__acts {
  display: flex;
  align-items: stretch;
  gap: 8px;
  margin-top: 8px;
  flex-wrap: wrap;
}
.an-card__acts .an-copy {
  width: 40px;
  flex: 0 0 auto;
}
.an-card__acts .an-copybtn {
  margin-top: 0;
  flex: 1 1 0; /* not `auto`: with the wrap, a long label would go to its own line */
}
.an-copybtn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
  padding: 5px 12px;
  border-radius: 7px;
  border: 1px solid rgba(var(--teal-rgb), 0.3);
  color: var(--teal);
  background: transparent;
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
  width: 100%;
  justify-content: center;
}
.an-copybtn.is-copied {
  color: var(--gain);
  border-color: rgba(var(--gain-rgb), 0.6);
}
.an-filter-facets {
  display: grid;
  gap: 14px;
  margin-top: 22px;
  padding-top: 18px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
}
.an-filter-facet {
  display: grid;
  grid-template-columns: minmax(96px, 112px) minmax(0, 1fr);
  align-items: start;
  column-gap: 18px;
}
.an-filter-facet__label {
  padding-top: 9px;
  color: var(--pewter);
  font-family: var(--font-hud);
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.04em;
}
.an-filter-facet .an-cats {
  min-width: 0;
  margin: 0;
}
.an-filter-facets + .an-count {
  margin-top: 18px;
}
/* Visible keyboard focus for the interactive controls (quality floor). */
.an-copy:focus-visible,
.an-copybtn:focus-visible {
  outline: 2px solid var(--teal);
  outline-offset: 2px;
  color: var(--gold-pale);
}
/* Advanced panel */
.an-adv {
  margin: 4px 0 8px;
  padding: 12px 14px;
  border: 1px solid rgba(255, 255, 255, 0.08);
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.02);
}
.an-adv__section {
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--gold);
  margin: 4px 0 8px;
}
.an-adv__settings {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 12px 28px;
  margin-bottom: 10px;
}
/* Each setting is a labelled column so the "Sell maxed at" toggle and the
   "Buy-in" switch line up on the same baseline instead of drifting. */
.an-set {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 5px;
}
.an-set__lbl {
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--ash);
}
/* Keep the switch's control row the same height as the toggle so both settings
   groups align. */
.an-set__switch {
  margin-top: 1px;
}
.an-set__switch :deep(.v-selection-control) {
  min-height: 30px;
}
.an-minitoggle :deep(.v-btn-toggle) {
  border: 1px solid rgba(255, 255, 255, 0.12);
  border-radius: 8px;
  overflow: hidden;
}
.an-minitoggle :deep(.v-btn) {
  text-transform: none;
  letter-spacing: 0;
}
.an-adv__grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 10px 14px;
}
.an-adv__chips {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  margin-top: 8px;
}
/* Vuetify chip-groups default to a ~48px min-height, which left a big empty gap
   under the "Rarity" label on mobile. Collapse it and tighten the chip gap. */
.an-adv__chips :deep(.v-chip-group) {
  min-height: 0;
  margin: 0;
  padding: 0;
}
.an-adv__chips :deep(.v-slide-group__content) {
  padding: 2px 0;
  gap: 6px;
}
.an-adv__chips :deep(.v-chip) {
  margin: 0;
}
.an-adv__lbl {
  font-size: 0.75rem;
  color: var(--ash);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
/* Source-kind badge */
.an-kind {
  display: inline-block;
  flex: none;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  border-radius: 5px;
  padding: 3px 7px;
  margin-right: 4px;
  border: 1px solid transparent;
}
.kind--sculpture { color: var(--gold); background: rgba(var(--gold-rgb), 0.14); border-color: rgba(var(--gold-rgb), 0.4); }
.kind--riven { color: var(--violet-pale); background: rgba(var(--violet-rgb), 0.16); border-color: rgba(var(--violet-rgb), 0.42); }
.kind--mod { color: var(--teal); background: rgba(var(--teal-rgb), 0.14); border-color: rgba(var(--teal-rgb), 0.4); }
/* Demand meter */
/* Verdict row: lay the plat/1k pill and the demand meter on one spaced line so
   the meter doesn't butt up against the pill (the global rule only sets margin). */
.an-card__verdict {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 14px;
}
.an-demand {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 0.75rem;
  font-weight: 700;
  letter-spacing: 0.02em;
  white-space: nowrap;
}
.an-demand__bar {
  display: inline-block;
  width: 42px;
  height: 5px;
  border-radius: 3px;
  background: rgba(255, 255, 255, 0.12);
  overflow: hidden;
}
.an-demand__bar i {
  display: block;
  height: 100%;
  border-radius: 3px;
  background: currentColor;
}
.dem--high { color: var(--gain); }
.dem--med { color: var(--gold); }
.dem--low { color: var(--demand-low); }
.dem--dead { color: var(--steel); }
.an-toggles {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 20px;
  margin-top: 6px;
}
.an-toggle :deep(.v-label) {
  font-size: 0.8rem;
  color: var(--silver);
  opacity: 1;
}
.an-hidden {
  color: var(--ash);
  margin-left: 6px;
  font-size: 0.92em;
}
@media (max-width: 640px) {
  .an-filter-facets {
    gap: 16px;
    margin-top: 18px;
    padding-top: 16px;
  }
  .an-filter-facet {
    grid-template-columns: minmax(0, 1fr);
    row-gap: 5px;
  }
  .an-filter-facet__label {
    padding: 0;
  }
}
</style>

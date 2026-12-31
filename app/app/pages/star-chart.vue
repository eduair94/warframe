<template>
  <div class="sc">
    <header class="sc-hero">
      <div class="sc-hero__text">
        <div class="an-eyebrow">Warframe · {{ t(`starSystems.${system}`) }}</div>
        <i18n-t keypath="starChart.hero.title" tag="h1" class="sc-title">
          <template #plat><span class="sc-accent">{{ t('starChart.hero.titlePlat') }}</span></template>
        </i18n-t>
        <p class="sc-lede">{{ t('starChart.hero.lede') }}</p>
        <div class="sc-hero__btns">
          <NuxtLink :to="localePath(system === 'tau' ? '/star-chart-3d?system=tau' : '/star-chart-3d')" class="sc-3d-btn">
            <v-icon size="18">mdi-rotate-orbit</v-icon>
            {{ t('starChart.hero.button3d') }}
            <span class="sc-3d-btn__arrow">→</span>
          </NuxtLink>
          <button class="sc-forma-btn" :class="{ 'is-on': formaMode }" :aria-pressed="formaMode ? 'true' : 'false'" @click="toggleForma">
            <v-icon size="17">mdi-vector-triangle</v-icon>
            {{ t('starChart.forma.toggle') }}
          </button>
        </div>
      </div>
      <div v-if="richest" class="sc-hero__deal">
        <div class="sc-hero__deal-label">{{ t('starChart.hero.dealLabel') }}</div>
        <button class="sc-hero__deal-name" @click="trackPlanetSelect(richest.planet, 'hero'); selectPlanet(richest.planet)">
          {{ richest.planet }} →
        </button>
        <div class="sc-hero__deal-plat">{{ fmtPlat(richest.value) }}<span>{{ t('starChart.units.perDrop') }}</span></div>
        <div class="sc-hero__deal-sub" v-if="richest.bestNode">
          {{ richest.bestNode.location }} · {{ richest.bestNode.gameMode }}
        </div>
      </div>
      <div v-else-if="loading" class="sc-hero__deal is-hold" aria-hidden="true"></div>
    </header>

    <div class="sc-stats">
      <div class="sc-stat"><div class="sc-stat__num">{{ planets.length ? stats.planets : '—' }}</div><div class="sc-stat__lbl">{{ t('starChart.stats.worldsCharted') }}</div></div>
      <div class="sc-stat"><div class="sc-stat__num is-gold">{{ planets.length ? fmtPlat(stats.topValue) : '—' }}</div><div class="sc-stat__lbl">{{ t('starChart.stats.bestDrop') }}</div></div>
      <div class="sc-stat"><div class="sc-stat__num is-teal">{{ planets.length ? stats.nodes : '—' }}</div><div class="sc-stat__lbl">{{ t('starChart.stats.missionsPriced') }}</div></div>
      <div class="sc-stat">
        <div class="sc-stat__num">{{ stats.topNode ? stats.topNode.location : '—' }}</div>
        <div class="sc-stat__lbl">{{ t('starChart.stats.topFarmNode') }}</div>
      </div>
    </div>

    <div v-if="formaMode && !loading && planets.length" class="sc-forma-note">
      <v-icon size="15" color="var(--gold-ink)">mdi-star-four-points</v-icon>
      <i18n-t keypath="starChart.forma.note" tag="span">
        <template #n><b>{{ formaPlanetSet.size }}</b></template>
      </i18n-t>
      <NuxtLink :to="localePath('/forma-relics')" class="sc-forma-note__link">{{ t('starChart.forma.listLink') }}</NuxtLink>
    </div>

    <!-- Loading -->
    <div v-if="loading" class="sc-loading">
      <div class="sc-loading__orbit"></div>
      <p>{{ t('starChart.loading') }}</p>
    </div>

    <!-- First-run empty -->
    <div v-else-if="!planets.length" class="sc-empty">
      <CatalogueEmpty>
        <v-icon color="var(--orokin)" size="40">mdi-orbit</v-icon>
        <p>{{ t('starChart.empty.title') }}</p>
        <span>{{ t('starChart.empty.sub') }}</span>
      </CatalogueEmpty>
    </div>

    <div v-else class="sc-main">
      <!-- ===== The chart ===== -->
      <section class="sc-chart" :aria-label="t('starChart.a11y.chart')">
        <StarSystemSwitch v-model="system" :counts="systemCounts" />
        <p v-if="system === 'tau'" class="sc-tau-note">{{ t('starSystems.tauNote') }}</p>
        <svg
          :viewBox="`0 0 ${map.width} ${map.height}`"
          class="sc-svg"
          role="group"
          aria-roledescription="star chart"
          @keydown="onSvgKey"
        >
          <defs>
            <radialGradient id="sunGrad" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stop-color="#fff8e6" />
              <stop offset="28%" stop-color="#ffe0a0" />
              <stop offset="55%" stop-color="#e79a45" stop-opacity="0.42" />
              <stop offset="100%" stop-color="#c8653d" stop-opacity="0" />
            </radialGradient>
            <radialGradient id="tauGrad" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stop-color="#ffffff" />
              <stop offset="26%" stop-color="#d9f3ff" />
              <stop offset="55%" stop-color="#5fc4f0" stop-opacity="0.45" />
              <stop offset="100%" stop-color="#2a8fc8" stop-opacity="0" />
            </radialGradient>
            <radialGradient id="glowGrad" cx="50%" cy="50%" r="50%">
              <stop offset="45%" stop-color="#ffdf9a" stop-opacity="0.95" />
              <stop offset="72%" stop-color="#e7b95c" stop-opacity="0.4" />
              <stop offset="100%" stop-color="#e7b95c" stop-opacity="0" />
            </radialGradient>
          </defs>

          <g aria-hidden="true">
            <image :href="`/img/worlds/cloud-${system}.webp`" v-bind="cloudBox" class="sc-cloud" preserveAspectRatio="none" />
            <g class="sc-stars">
              <circle v-for="(s, i) in starfield" :key="'s' + i" :cx="s.x * map.width" :cy="s.y * map.height" :r="s.r" :opacity="s.o" fill="#cfd6ea" />
            </g>
            <ellipse v-for="(o, i) in map.orbits" :key="'o' + i" v-bind="o" class="sc-orbit" />
            <!-- solar rails (junction connections) -->
            <line v-for="(e, i) in map.rails" :key="'e' + i" v-bind="e" class="sc-rail" />
            <!-- the Sun, or the two stars of Tau -->
            <template v-if="system === 'tau'">
              <circle :cx="map.star.x" :cy="map.star.y" :r="map.star.r" fill="url(#tauGrad)" class="sc-sun-halo" />
              <circle :cx="map.star.x + map.star.r * 1.15" :cy="map.star.y - map.star.r * 0.3" :r="map.star.r * 0.42" fill="url(#tauGrad)" />
            </template>
            <circle v-else :cx="map.star.x" :cy="map.star.y" :r="map.star.r * 1.7" fill="url(#sunGrad)" class="sc-sun-halo" />
          </g>

          <!-- planets -->
          <g
            v-for="p in scene"
            :key="p.name"
            class="sc-planet"
            :class="{ 'is-selected': p.name === selected, 'is-forma-hot': formaMode && isFormaPlanet(p.name), 'is-forma-cold': formaMode && !isFormaPlanet(p.name) }"
            role="button"
            tabindex="0"
            :aria-label="t('starChart.a11y.planet', { planet: p.name, value: fmtPlat(p.value), count: p.nodeCount })"
            :aria-pressed="p.name === selected ? 'true' : 'false'"
            @click="trackPlanetSelect(p.name, 'tile'); selectPlanet(p.name)"
            @focus="onPlanetFocus(p.name)"
            @keydown.enter.prevent="selectPlanet(p.name)"
            @keydown.space.prevent="selectPlanet(p.name)"
          >
            <circle :cx="p.x" :cy="p.y" :r="p.r * 1.22 + p.t * 22" fill="url(#glowGrad)" :opacity="0.08 + p.t * 0.92" class="sc-planet__glow" />
            <circle :cx="p.x" :cy="p.y" :r="Math.max(p.r + 6, 30)" fill="transparent" />
            <image v-if="p.picture" :href="p.picture" :x="p.x - p.half" :y="p.y - p.half" :width="p.half * 2" :height="p.half * 2" class="sc-planet__pic" />
            <path v-else :d="`M${p.x} ${p.y - p.r}L${p.x + p.r} ${p.y}L${p.x} ${p.y + p.r}L${p.x - p.r} ${p.y}Z`" class="sc-planet__zone" />
            <circle :cx="p.x" :cy="p.y" :r="p.r + 6" class="sc-planet__ring" />
            <text :x="p.x" :y="p.y + p.r + 4" class="sc-planet__label" :font-size="map.font" text-anchor="middle">
              <tspan v-for="(line, i) in p.lines" :key="i" :x="p.x" dy="1em">{{ line + ' ' }}</tspan>
              <tspan v-if="!narrow" :x="p.x" dy="1.05em" class="sc-planet__plat">{{ fmtPlat(p.value) }}p</tspan>
            </text>
          </g>
        </svg>

        <div class="sc-legend">
          <span class="sc-legend__lbl">{{ t('starChart.legend.sparse') }}</span>
          <span class="sc-legend__bar"></span>
          <span class="sc-legend__lbl">{{ t('starChart.legend.rich') }}</span>
          <span class="sc-legend__hint">{{ system === 'tau' ? t('starChart3d.legend.glow') : t('starChart.legend.hint') }}</span>
        </div>
        <StarChartWorlds class="sc-worlds--phone" :worlds="worlds" :selected="selected" :format="fmtPlat" @select="pickWorld" />
      </section>

      <!-- ===== Detail panel ===== -->
      <aside ref="panel" class="sc-panel" aria-live="polite">
        <StarChartWorlds v-if="!selectedData" class="sc-panel__idle" :worlds="worlds" :selected="selected" :format="fmtPlat" @select="pickWorld" />
        <div v-else class="sc-panel__body">
          <div class="sc-panel__head">
            <div>
              <div class="an-eyebrow">{{ t('starChart.panel.missions', { count: selectedData.nodeCount }, selectedData.nodeCount) }}</div>
              <h2 class="sc-panel__title" tabindex="-1">{{ selectedData.planet }}</h2>
              <div class="sc-panel__wiki">
                <a :href="worldWikiUrl(selectedData.planet)" target="_blank" rel="noopener noreferrer">
                  {{ t('starChart.panel.wiki') }} <v-icon size="11">mdi-open-in-new</v-icon>
                </a>
                <a
                  v-if="selectedWikiMap"
                  :href="selectedWikiMap.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="sc-panel__wiki-map"
                >
                  <v-icon size="11">mdi-map-search-outline</v-icon>
                  {{ t('starChart.panel.interactiveMap', { title: selectedWikiMap.title }) }}
                </a>
              </div>
            </div>
            <div class="sc-panel__best">
              <span>{{ fmtPlat(selectedData.value) }}</span><small>{{ t('starChart.units.perDropBest') }}</small>
            </div>
          </div>

          <ul class="sc-nodes">
            <li v-for="node in selectedData.nodes" :key="node.location" class="sc-node" :class="{ 'is-open': openNode === node.location }">
              <button class="sc-node__head" @click="toggleNode(node.location)" :aria-expanded="openNode === node.location ? 'true' : 'false'">
                <div class="sc-node__id">
                  <span class="sc-node__name">{{ node.location }}<v-icon v-if="formaMode && nodeHasForma(node)" size="13" color="var(--gold-ink)" class="sc-node__forma" :title="t('starChart.forma.nodeTip')">mdi-vector-triangle</v-icon></span>
                  <span class="sc-node__mode">{{ node.gameMode }}<template v-if="node.isEvent"> · {{ t('starChart.node.event') }}</template></span>
                </div>
                <div class="sc-node__val" :class="valueClass(node.value)">
                  {{ fmtPlat(node.value) }}<small>p</small>
                </div>
                <v-icon class="sc-node__chev" size="20">{{ openNode === node.location ? 'mdi-chevron-up' : 'mdi-chevron-down' }}</v-icon>
              </button>

              <div v-if="openNode === node.location" class="sc-node__body">
                <NuxtLink
                  :to="localePath('/mission/' + missionSlug(selectedData.planet, node.location))"
                  class="sc-node__details"
                >{{ t('starChart.missionDetails') }} →</NuxtLink>
                <div v-for="rot in node.rotations" :key="rot.rotation || 'flat'" class="sc-rot">
                  <div class="sc-rot__head" v-if="rot.rotation">
                    <span class="sc-rot__badge" :data-rot="rot.rotation">{{ rot.rotation }}</span>
                    <span class="sc-rot__val">{{ fmtPlat(rot.value) }} {{ t('starChart.units.perDrop') }}</span>
                  </div>
                  <div v-for="(rw, i) in sortedRewards(rot.rewards)" :key="i" class="sc-reward" :class="{ 'is-dud': !rw.tradeable, 'is-focus': focusItem && rw.itemName === focusItem, 'is-forma': formaMode && rewardIsForma(rw.itemName) }">
                    <img
                      class="sc-reward__thumb"
                      :src="itemThumb({ itemName: rw.itemName, thumb: rw.thumb })"
                      :alt="rewardName(rw)"
                      loading="lazy"
                      @error="onImgError"
                    />
                    <button class="sc-reward__name" @click="openDrops(rw.itemName)">{{ rewardName(rw) }}</button>
                    <span class="sc-reward__chance"><i class="sc-dot" :style="{ background: rarityColor(rw.rarity) }"></i>{{ fmtChance(rw.chance) }}%</span>
                    <span class="sc-reward__plat">
                      <template v-if="rw.tradeable">
                        <span class="sc-reward__price">{{ fmtPlat(rw.price) }}p</span>
                        <small v-if="rewardMeta(rw).vol !== null" class="sc-reward__vol" :class="{ 'is-thin': rewardMeta(rw).thin }" :title="rewardMeta(rw).note">
                          {{ t('starChart.units.vol') }} {{ rewardMeta(rw).vol }}<template v-if="rewardMeta(rw).thin"> ⚠</template>
                        </small>
                      </template>
                      <template v-else>—</template>
                    </span>
                  </div>
                </div>
              </div>
            </li>
          </ul>
        </div>
      </aside>
    </div>

    <!-- Find where to farm an item -->
    <section v-if="!loading && planets.length" class="sc-find">
      <div class="sc-find__text">
        <div class="an-eyebrow">{{ t('starChart.find.eyebrow') }}</div>
        <!-- h2, not h3: this is a top-level section under the page h1. The only
             other h2 (the planet panel) is conditionally rendered, so an h3 here
             skipped a level whenever no planet was selected (heading-order). -->
        <h2 class="sc-find__title">{{ t('starChart.find.title') }}</h2>
      </div>
      <v-autocomplete
        v-model="findItem"
        :items="itemChoices"
        item-title="title"
        item-value="value"
        density="compact"
        hide-details
        clearable
        prepend-inner-icon="mdi-magnify"
        :label="t('starChart.find.searchLabel')"
        placeholder="Lith C7"
        persistent-placeholder
        class="sc-find__input"
        @update:model-value="onFind"
      ></v-autocomplete>
      <button class="sc-guide-btn" @click="trackDialog('warframe_guide'); guideOpen = true">
        <v-icon size="16">mdi-shield-star-outline</v-icon>
        {{ t('starChart.find.guideButton') }}
      </button>
    </section>

    <DropLocationsDialog v-model="dropsDialog" :item-name="dropsItem" />
    <WarframeGuideDialog
      v-model="guideOpen"
      :planet-names="chartPlanetNames"
      @locate="onGuideLocate"
    />

    <v-alert v-if="!loading && planets.length" class="sc-disclaimer an-disclaimer" type="info" density="compact">
      {{ t('starChart.disclaimer') }}
    </v-alert>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, nextTick, watch } from 'vue'
import { useDisplay } from 'vuetify'
import type { DropReward } from '~/composables/useDropMap'
import { flatStarMap, parseStarSystem, starSystemOf, worldPicture, type StarSystem } from '~/utils/starSystems'

// Deterministic pseudo-stars (no Math.random so SSR/CSR match), in parts of the map.
function makeStars(n: number) {
  const out = []
  let seed = 7
  const rnd = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    return seed / 0x7fffffff
  }
  for (let i = 0; i < n; i++) {
    out.push({ x: rnd(), y: rnd(), r: 0.4 + rnd() * 1.1, o: 0.15 + rnd() * 0.5 })
  }
  return out
}

// Fallback thumbnail (void-diamond) for rewards with no market listing.
const PLACEHOLDER_IMG =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='40'%3E%3Crect width='40' height='40' fill='%232a2a3d'/%3E%3Cpath d='M20 9 L29 20 L20 31 L11 20 Z' fill='none' stroke='%23c8a85c' stroke-width='2' opacity='0.7'/%3E%3C/svg%3E"

const { t } = useI18n()
const { localItemName, localName } = useLocalizedName()
const items = useItemsStore()
const { itemThumb } = useItemThumb()
// One column up to 900 px, like the styles below.
const { mobile } = useDisplay({ mobileBreakpoint: 901 })
// The upright map, with bigger names.
const { mobile: narrow } = useDisplay({ mobileBreakpoint: 700 })
const { loading, planets, planetsByName, maxValue, richest, stats, load, rewardMeta, sortedRewards } = useDropMap()
const localePath = useLocalePath()
const route = useRoute()
const router = useRouter()
const { rewardIsForma } = useFormaRelics({ server: false })
const { trackAction, trackDialog, trackFilter, trackSelectItem } = useAnalytics()

const starfield = makeStars(90)

// Which affordance moved the user between worlds (map tile vs the hero's
// best-deal shortcut) is the question this chart exists to answer.
function trackPlanetSelect(planet: string, method: string) {
  trackAction('planet_select', { planet, method })
}

const system = ref<StarSystem>(parseStarSystem(route.query.system))
const selected = ref('')
const openNode = ref('')
const dropsDialog = ref(false)
const dropsItem = ref('')
const findItem = ref('')
const guideOpen = ref(false)
const focusItem = ref('')
/** Forma preset: dim worlds that don't drop a currently-dropping Forma relic. */
const formaMode = ref(false)
const panel = ref<HTMLElement | null>(null)

const allItems = computed(() => items.allItems)
const itemIndex = computed(() => buildItemIndex(allItems.value as any[]))

// --- Forma preset -------------------------------------------------------
// Worlds whose nodes drop a currently-dropping Forma relic. Drives the dim /
// highlight of the star map when Forma mode is on.
const formaPlanetSet = computed<Set<string>>(() => {
  const s = new Set<string>()
  for (const p of planets.value) {
    if ((p.nodes || []).some((n: any) => nodeHasForma(n))) s.add(p.planet)
  }
  return s
})
function nodeHasForma(node: any): boolean {
  return (node.rotations || []).some((rot: any) =>
    (rot.rewards || []).some((rw: any) => rw.itemName && rewardIsForma(rw.itemName)),
  )
}
function isFormaPlanet(name: string): boolean {
  return formaPlanetSet.value.has(name)
}
function toggleForma() {
  formaMode.value = !formaMode.value
  trackFilter('forma_mode', formaMode.value)
  const query: Record<string, any> = { ...route.query }
  if (formaMode.value) query.forma = '1'
  else delete query.forma
  router.replace({ query })
}

const selectedData = computed(() =>
  selected.value ? planetsByName.value[selected.value] : null,
)
const selectedWikiMap = computed(() =>
  selectedData.value ? worldWikiMap(selectedData.value.planet) : null,
)
// Localized title for display/search, English item_name kept as the value so the
// selection still resolves as a lookup key for the drop-locations dialog.
const itemChoices = computed<{ title: string; value: string }[]>(() =>
  (allItems.value as any[])
    .filter((i) => i && i.item_name)
    .map((i) => ({ title: localItemName(i), value: i.item_name })),
)
const chartPlanetNames = computed(() => new Set(planets.value.map((p) => p.planet)))

const map = computed(() => flatStarMap(system.value, planets.value.map((p) => p.planet), narrow.value))
// Every world of the system on show: where it goes, and how bright its best mission makes it.
const scene = computed(() =>
  map.value.worlds.map((w) => {
    const p = planetsByName.value[w.name]!
    return { ...w, value: p.value, nodeCount: p.nodeCount, t: Math.min(1, p.value / maxValue.value), picture: worldPicture(w.name) }
  }),
)
const cloudBox = computed(() => {
  const { star, width, height } = map.value
  const half = system.value === 'tau' ? Math.max(width, height) * 0.62 : 0
  return half
    ? { x: star.x - half, y: star.y - half, width: half * 2, height: half * 2 }
    : { x: -width * 0.12, y: star.y - height * 0.56, width: width * 1.24, height: height * 1.12 }
})
const systemCounts = computed(() => {
  const n: Record<StarSystem, number> = { origin: 0, tau: 0 }
  for (const p of planets.value) if (!formaMode.value || isFormaPlanet(p.planet)) n[starSystemOf(p.planet)]++
  return n
})
watch(system, (now) => {
  if (selected.value && starSystemOf(selected.value) !== now) selected.value = ''
  trackAction('star_system', { system: now })
  const query: Record<string, any> = { ...route.query }
  if (now === 'tau') query.system = 'tau'
  else delete query.system
  router.replace({ query })
})

onMounted(() => {
  const qf = route.query.forma
  if (qf === '1' || qf === 'true') formaMode.value = true
  load()
  finishLoading()
})

// The worlds as a list, best first; with the Forma filter on, only the ones that have Forma.
const worlds = computed(() =>
  scene.value
    .filter((w) => !formaMode.value || isFormaPlanet(w.name))
    .map((w) => ({ planet: w.name, value: w.value }))
    .sort((a, b) => b.value - a.value),
)
// Tau has two worlds: beside its map there is room to open the best one at once.
watch([system, () => planets.value.length], () => {
  const best = worlds.value[0]
  if (system.value === 'tau' && best && !selected.value && !mobile.value) selectPlanet(best.planet)
}, { flush: 'post' })
function pickWorld(name: string) {
  trackPlanetSelect(name, 'list')
  selectPlanet(name)
  // On a desktop the world takes the place of the list, and the pressed button goes away with it.
  if (!mobile.value) nextTick(() => panel.value?.querySelector<HTMLElement>('.sc-panel__title')?.focus({ preventScroll: true }))
}
function selectPlanet(name: string) {
  system.value = starSystemOf(name)
  selected.value = name
  openNode.value = ''
  focusItem.value = ''
  const first = planetsByName.value[name]
  if (first && first.nodes && first.nodes.length) openNode.value = first.nodes[0]!.location
  if (mobile.value) {
    nextTick(() => {
      const el = panel.value
      if (el && el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }
}

// Guide → chart. Standard part-blueprints and prime relics are both real
// mission drops: open the named world at the exact node and highlight the
// part's reward row; relics (no planet) open the drop-locations dialog.
function onGuideLocate(payload: { item: string; planet?: string; node?: string }) {
  if (payload.planet && planetsByName.value[payload.planet]) {
    selectPlanet(payload.planet)
    focusItem.value = payload.item || ''
    const p = planetsByName.value[payload.planet]!
    const target =
      (payload.node && p.nodes.find((n: any) => n.location === payload.node)) ||
      p.nodes.find((n: any) =>
        (n.rotations || []).some((r: any) =>
          (r.rewards || []).some((rw: any) => rw.itemName === payload.item),
        ),
      )
    if (target) openNode.value = target.location
    nextTick(() => {
      const el = document.querySelector('.sc-reward.is-focus')
      if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' })
    })
  } else if (payload.item) {
    openDrops(payload.item)
  }
}
function onPlanetFocus(name: string) {
  // keyboard focus previews the world without committing scroll
  selected.value = name
}
function onSvgKey(e: KeyboardEvent) {
  const keys = ['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp']
  if (!keys.includes(e.key)) return
  const order = scene.value.map((w) => w.name)
  if (!order.length) return
  e.preventDefault()
  const cur = order.indexOf(selected.value)
  const dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1
  const next = order[(cur + dir + order.length) % order.length]!
  selectPlanet(next)
}
function toggleNode(location: string) {
  openNode.value = openNode.value === location ? '' : location
  // only the expand is a read of the reward table; the collapse is noise
  if (openNode.value) trackAction('node_expand', { node: location })
}
// Localized reward display name (items scope). The English itemName stays the
// lookup key everywhere (thumb, drops dialog, market resolve); only text/alt
// use this. Falls back to the English name when unresolved or on the en locale.
function rewardName(rw: DropReward): string {
  const item = resolveMarketItem(rw && rw.itemName, itemIndex.value)
  return localName('items', item?.url_name, (rw && rw.itemName) || '')
}
function openDrops(name: string) {
  dropsItem.value = name
  dropsDialog.value = true
  trackDialog('drop_locations', { item_name: name })
}
function onFind(name: string) {
  // fires on selection/clear, not per keystroke, so it is safe to report as-is
  if (name) {
    trackSelectItem(name, { source: 'map_find' })
    openDrops(name)
  }
}
function valueClass(v: number): string {
  const t = v / maxValue.value
  if (t >= 0.5) return 'is-gold'
  if (t >= 0.2) return 'is-mid'
  return 'is-low'
}
function onImgError(e: any) {
  const img = e.target
  if (!img || img.dataset.fallback) return
  img.dataset.fallback = '1'
  img.src = PLACEHOLDER_IMG
}
function fmtPlat(n: number): string {
  const v = Number(n) || 0
  return v >= 100 ? Math.round(v).toLocaleString('en-US') : v.toFixed(1)
}
function fmtChance(n: number): string {
  const v = Number(n) || 0
  return v >= 10 ? v.toFixed(0) : v.toFixed(2).replace(/\.?0+$/, '')
}
function finishLoading(attempt = 0) {
  nextTick(() => {
    const el = document.getElementById('spinner-wrapper')
    if (el) el.style.display = 'none'
    else if (attempt < 20) finishLoading(attempt + 1)
  })
}
</script>

<style scoped>
.sc {
  color: var(--ink);
  padding-bottom: 8px;
}
.an-eyebrow {
  font-family: 'Rajdhani', sans-serif;
  text-transform: uppercase;
  letter-spacing: 0.22em;
  font-size: 0.75rem;
  color: var(--slate);
  margin-bottom: 6px;
}

/* ---- hero ---- */
.sc-hero {
  display: flex;
  gap: 24px;
  align-items: flex-end;
  justify-content: space-between;
  flex-wrap: wrap;
  margin: 6px 0 22px;
}
.sc-hero__text { max-width: 640px; }
.sc-title {
  font-family: 'Cinzel', serif;
  font-weight: 700;
  font-size: clamp(2rem, 5vw, 3.1rem);
  line-height: 1.05;
  color: var(--ivory);
  margin: 0 0 12px;
}
.sc-accent { color: var(--energy); }
.sc-lede {
  font-family: 'Open Sans', sans-serif;
  color: var(--silver);
  font-size: 1rem;
  line-height: 1.6;
  margin: 0;
}
.sc-hero__deal {
  border: 1px solid rgba(var(--energy-rgb), 0.3);
  background: linear-gradient(180deg, rgba(var(--energy-rgb), 0.08), rgba(12, 13, 24, 0.2));
  clip-path: polygon(12px 0, 100% 0, 100% calc(100% - 12px), calc(100% - 12px) 100%, 0 100%, 0 12px);
  padding: 14px 18px;
  min-width: 210px;
}
/* Its place while the map loads. */
.sc-hero__deal.is-hold {
  min-height: 146px;
  visibility: hidden;
}
.sc-hero__deal-label {
  font-family: 'Rajdhani', sans-serif;
  text-transform: uppercase;
  letter-spacing: 0.16em;
  font-size: 0.75rem;
  color: var(--slate);
}
.sc-hero__deal-name {
  display: block;
  font-family: 'Cinzel', serif;
  font-size: 1.3rem;
  color: var(--energy-ink);
  background: none;
  border: none;
  padding: 2px 0;
  cursor: pointer;
  text-align: left;
}
.sc-hero__deal-name:hover { color: var(--energy-pale); }
.sc-hero__deal-plat {
  font-family: 'Rajdhani', sans-serif;
  font-weight: 700;
  font-size: 1.8rem;
  color: var(--gold-ink);
  line-height: 1.1;
}
.sc-hero__deal-plat span { font-size: 0.8rem; color: var(--slate); margin-left: 4px; }
.sc-hero__deal-sub { font-size: 0.8rem; color: var(--haze); }
.sc-3d-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 16px;
  font-family: 'Rajdhani', sans-serif;
  font-weight: 700;
  font-size: 0.86rem;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  text-decoration: none;
  color: var(--energy-ink);
  border: 1px solid rgba(var(--energy-rgb), 0.45);
  background: linear-gradient(180deg, rgba(var(--energy-rgb), 0.1), rgba(12, 13, 24, 0.3));
  clip-path: polygon(10px 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%, 0 10px);
  transition: border-color 0.15s ease, color 0.15s ease;
}
.sc-3d-btn:hover {
  color: var(--energy-pale);
  border-color: rgba(127, 240, 235, 0.8);
}
.sc-3d-btn__arrow { color: var(--gold-ink); }
.sc-hero__btns { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; margin-top: 14px; }
.sc-forma-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  background: rgba(var(--teal-rgb), 0.08);
  border: 1px solid rgba(var(--teal-rgb), 0.45);
  cursor: pointer;
  padding: 8px 14px;
  font-family: 'Rajdhani', sans-serif;
  font-weight: 700;
  font-size: 0.82rem;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--energy-ink);
  clip-path: polygon(8px 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%, 0 8px);
  transition: background 0.15s ease, color 0.15s ease;
}
.sc-forma-btn:hover { background: rgba(var(--teal-rgb), 0.16); }
.sc-forma-btn.is-on { background: var(--gold-ink); color: var(--on-gold); border-color: var(--gold-ink); }
.sc-forma-note {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin: -8px 0 18px;
  font-family: 'Rajdhani', sans-serif;
  font-size: 0.86rem;
  color: #cbd0e0;
  border: 1px solid rgba(var(--gold-rgb), 0.3);
  background: rgba(var(--gold-rgb), 0.06);
  padding: 8px 14px;
  clip-path: polygon(8px 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%, 0 8px);
}
.sc-forma-note b { color: var(--gold-ink); }
.sc-forma-note__link { color: var(--energy-ink); text-decoration: none; margin-left: auto; white-space: nowrap; }
.sc-forma-note__link:hover { text-decoration: underline; }

/* ---- stats ---- */
.sc-stats {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 1px;
  background: rgba(var(--orokin-rgb), 0.18);
  border: 1px solid rgba(var(--orokin-rgb), 0.18);
  margin-bottom: 24px;
}
.sc-stat { background: var(--dusk); padding: 14px 16px; }
.sc-stat__num {
  font-family: 'Rajdhani', sans-serif;
  font-weight: 700;
  font-size: 1.5rem;
  color: var(--ink);
  line-height: 1.1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sc-stat__num.is-gold { color: var(--gold-ink); }
.sc-stat__num.is-teal { color: var(--energy); }
.sc-stat__lbl {
  font-family: 'Rajdhani', sans-serif;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  font-size: 0.75rem;
  color: var(--slate);
  margin-top: 2px;
}

/* ---- loading / empty ---- */
.sc-loading, .sc-empty {
  text-align: center;
  padding: 70px 16px;
  color: var(--silver);
}
.sc-loading__orbit {
  width: 54px; height: 54px;
  margin: 0 auto 18px;
  border: 2px solid rgba(var(--orokin-rgb), 0.25);
  border-top-color: var(--orokin);
  border-radius: 50%;
  animation: sc-spin 0.9s linear infinite;
}
.sc-loading p, .sc-empty p {
  font-family: 'Rajdhani', sans-serif;
  font-size: 1.1rem;
  color: var(--moon);
  margin: 4px 0;
}
.sc-empty span { font-size: 0.86rem; color: var(--slate); }
@keyframes sc-spin { to { transform: rotate(360deg); } }

/* ---- main layout ---- */
.sc-main {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(300px, 0.9fr);
  gap: 18px;
  align-items: start;
}
/* Beside the map the panel is as tall as the map, and its list scrolls inside. */
@media (min-width: 902px) {
  .sc-main { align-items: stretch; }
  .sc-panel { position: relative; min-height: 560px; }
  .sc-panel__idle { position: absolute; inset: 0; overflow-y: auto; }
  .sc-panel__body { position: absolute; inset: 0; display: flex; flex-direction: column; }
  .sc-panel__body .sc-nodes { flex: 1; min-height: 0; }
}
.sc-chart {
  border: 1px solid rgba(var(--orokin-rgb), 0.2);
  background:
    radial-gradient(60% 50% at 50% 45%, rgba(var(--energy-rgb), 0.05), transparent 70%),
    linear-gradient(180deg, #0a0b16 0%, #06070e 100%);
  clip-path: polygon(14px 0, 100% 0, 100% calc(100% - 14px), calc(100% - 14px) 100%, 0 100%, 0 14px);
  padding: 12px 12px 4px;
  position: sticky;
  top: 12px;
}
.sc-svg { width: 100%; height: auto; display: block; margin-top: 8px; touch-action: manipulation; }
.sc-tau-note { margin: 10px 4px 0; font-family: 'Rajdhani', sans-serif; font-size: 0.95rem; color: var(--silver); }
.sc-cloud { opacity: 0.8; }

.sc-sun-halo { animation: sc-pulse 5s ease-in-out; transform-origin: center; }
@keyframes sc-pulse { 0%, 100% { opacity: 0.85; } 50% { opacity: 1; } }
.sc-stars circle { animation: sc-twinkle 4s ease-in-out; }
@keyframes sc-twinkle { 0%, 100% { opacity: 0.4; } 50% { opacity: 0.9; } }

.sc-orbit { fill: none; stroke: rgba(190, 200, 230, 0.13); stroke-width: 1; stroke-dasharray: 2 5; }
.sc-rail { stroke: rgba(var(--gold-ink-rgb), 0.26); stroke-width: 1.2; }

.sc-planet { cursor: pointer; outline: none; transition: opacity 0.25s ease; }
.sc-planet.is-forma-cold { opacity: 0.16; }
.sc-planet.is-forma-hot .sc-planet__glow { opacity: 1; }
.sc-planet__pic { transition: transform 0.18s ease; transform-box: fill-box; transform-origin: center; }
.sc-planet:hover .sc-planet__pic { transform: scale(1.07); }
.sc-planet__zone { fill: #0f3d3b; stroke: var(--energy-ink); stroke-width: 1.5; }
.sc-planet__glow { transition: opacity 0.2s ease; pointer-events: none; }
.sc-planet__ring { fill: none; stroke: transparent; stroke-width: 2; pointer-events: none; }
.sc-planet:hover .sc-planet__ring { stroke: rgba(var(--gold-ink-rgb), 0.55); }
.sc-planet.is-selected .sc-planet__ring { stroke: #fff; animation: sc-ring 2.4s ease-in-out 2; }
.sc-planet:focus-visible .sc-planet__ring { stroke: var(--energy); stroke-width: 3.5; }
@keyframes sc-ring { 0%, 100% { opacity: 0.5; } 50% { opacity: 1; } }
.sc-planet__label {
  font-family: 'Rajdhani', sans-serif;
  font-weight: 600;
  letter-spacing: 0.02em;
  fill: var(--pearl);
  pointer-events: none;
  paint-order: stroke;
  stroke: #06070e;
  stroke-width: 3px;
  stroke-linejoin: round;
}
.sc-planet.is-selected .sc-planet__label { fill: var(--ivory); }
.sc-planet:hover .sc-planet__label { fill: var(--gold-ink); }
.sc-planet__plat { fill: var(--gold-ink); }
.sc-planet:focus-visible .sc-planet__label { fill: var(--energy); }

.sc-legend {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 8px 10px 6px;
  font-family: 'Rajdhani', sans-serif;
  font-size: 0.75rem;
  color: var(--slate);
  text-transform: uppercase;
  letter-spacing: 0.06em;
}
.sc-legend__bar {
  width: 90px; height: 8px;
  background: linear-gradient(90deg, rgba(231, 185, 92, 0.1), #e7b95c 70%, #ffdf9a);
  border-radius: 2px;
}
.sc-legend__hint { margin-left: auto; text-transform: none; letter-spacing: 0.02em; color: var(--ink-dim); }

/* ---- detail panel ---- */
.sc-panel {
  border: 1px solid rgba(var(--orokin-rgb), 0.2);
  background: linear-gradient(180deg, #12142400, var(--night));
  clip-path: polygon(0 0, calc(100% - 14px) 0, 100% 14px, 100% 100%, 14px 100%, 0 calc(100% - 14px));
  min-height: 300px;
}
.sc-worlds--phone { display: none; }
.sc-panel__head {
  display: flex; align-items: flex-start; justify-content: space-between; gap: 12px;
  padding: 16px 18px 12px;
  border-bottom: 1px solid rgba(var(--orokin-rgb), 0.18);
}
.sc-panel__title { font-family: 'Cinzel', serif; font-size: 1.6rem; color: var(--gold-ink); margin: 0; }
.sc-panel__wiki {
  display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-top: 4px;
  font-family: 'Rajdhani', sans-serif; font-size: 0.75rem;
  text-transform: uppercase; letter-spacing: 0.08em;
}
.sc-panel__wiki a { color: var(--slate); text-decoration: none; }
.sc-panel__wiki a:hover { color: var(--gold-ink); text-decoration: underline; }
.sc-panel__wiki .sc-panel__wiki-map { color: var(--energy-ink); }
.sc-panel__wiki .sc-panel__wiki-map:hover { color: var(--energy-pale); }
.sc-panel__best { text-align: right; white-space: nowrap; }
.sc-panel__best span { font-family: 'Rajdhani', sans-serif; font-weight: 700; font-size: 1.5rem; color: var(--gold-ink); }
.sc-panel__best small { display: block; font-size: 0.75rem; color: var(--slate); text-transform: uppercase; letter-spacing: 0.1em; }

.sc-nodes { list-style: none; margin: 0; padding: 6px; overflow-y: auto; }
.sc-node { border-bottom: 1px solid rgba(255, 255, 255, 0.05); }
.sc-node__head {
  width: 100%;
  display: flex; align-items: center; gap: 10px;
  background: none; border: none; cursor: pointer;
  padding: 10px 8px; text-align: left; color: inherit;
}
.sc-node__head:hover { background: rgba(var(--orokin-rgb), 0.05); }
.sc-node__id { flex: 1; min-width: 0; }
.sc-node__name { display: block; font-weight: 600; color: var(--ink); font-size: 0.98rem; }
.sc-node__mode {
  font-family: 'Rajdhani', sans-serif; text-transform: uppercase;
  letter-spacing: 0.06em; font-size: 0.75rem; color: var(--slate);
}
.sc-node__val { font-family: 'Rajdhani', sans-serif; font-weight: 700; font-size: 1.08rem; white-space: nowrap; }
.sc-node__val small { font-size: 0.75rem; color: var(--slate); margin-left: 1px; }
.sc-node__val.is-gold { color: var(--gold-ink); }
.sc-node__val.is-mid { color: var(--orokin); }
.sc-node__val.is-low { color: var(--slate); }
.sc-node__chev { color: var(--slate) !important; }

.sc-node__body { padding: 4px 8px 12px; }
.sc-node__details {
  display: inline-block; margin-bottom: 8px;
  font-family: 'Rajdhani', sans-serif; font-size: 0.76rem; font-weight: 600;
  text-transform: uppercase; letter-spacing: 0.06em;
  color: var(--energy-ink); text-decoration: none;
}
.sc-node__details:hover { color: var(--energy-pale); text-decoration: underline; }
.sc-rot { margin-bottom: 8px; }
.sc-rot__head { display: flex; align-items: center; gap: 8px; margin: 6px 0 4px; }
.sc-rot__badge {
  font-family: 'Rajdhani', sans-serif; font-weight: 700; font-size: 0.75rem;
  width: 18px; height: 18px; display: grid; place-items: center; color: var(--night);
}
.sc-rot__badge[data-rot='A'] { background: var(--rotation-a); }
.sc-rot__badge[data-rot='B'] { background: var(--orokin); }
.sc-rot__badge[data-rot='C'] { background: var(--rotation-c); }
.sc-rot__badge[data-rot='D'] { background: #9a7bcf; }
.sc-rot__val { font-family: 'Rajdhani', sans-serif; font-size: 0.75rem; color: var(--slate); text-transform: uppercase; letter-spacing: 0.06em; }

.sc-reward {
  display: grid;
  grid-template-columns: 30px 1fr auto auto;
  align-items: center;
  gap: 9px;
  padding: 5px 4px;
}
.sc-reward.is-dud { opacity: 0.75; }
.sc-reward.is-focus {
  background: rgba(var(--energy-rgb), 0.1);
  box-shadow: inset 0 0 0 1px rgba(var(--energy-rgb), 0.45);
  border-radius: 2px;
}
.sc-reward.is-focus .sc-reward__name { color: var(--energy-ink); }
.sc-reward.is-forma { background: rgba(var(--gold-ink-rgb), 0.08); box-shadow: inset 0 0 0 1px rgba(var(--gold-ink-rgb), 0.35); }
.sc-reward.is-forma .sc-reward__name { color: var(--gold-ink); }
.sc-node__forma { vertical-align: -2px; margin-left: 5px; }
.sc-reward__thumb { width: 30px; height: 30px; object-fit: contain; }
.sc-reward__name {
  background: none; border: none; text-align: left; cursor: pointer;
  color: var(--pearl); font-size: 0.9rem; padding: 0; min-width: 0;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.sc-reward__name:hover { color: var(--energy); text-decoration: underline; }
.sc-reward__chance { display: inline-flex; align-items: center; gap: 5px; font-size: 0.84rem; color: var(--silver); font-variant-numeric: tabular-nums; white-space: nowrap; }
.sc-reward__plat { display: flex; flex-direction: column; align-items: flex-end; line-height: 1.15; white-space: nowrap; }
.sc-reward__price { font-family: 'Rajdhani', sans-serif; font-weight: 600; color: var(--gold-ink); font-size: 0.9rem; }
.sc-reward__vol {
  font-family: 'Rajdhani', sans-serif; font-size: 0.75rem; color: var(--slate);
  text-transform: uppercase; letter-spacing: 0.04em; white-space: nowrap;
}
.sc-reward__vol.is-thin { color: var(--rose-pale); }
.sc-dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; flex: none; }

/* ---- find ---- */
.sc-find {
  display: flex; align-items: center; gap: 20px; flex-wrap: wrap;
  margin-top: 24px; padding: 16px 18px;
  border: 1px solid rgba(var(--energy-rgb), 0.2);
  background: linear-gradient(180deg, rgba(var(--energy-rgb), 0.05), transparent);
}
.sc-find__title { font-family: 'Cinzel', serif; font-size: 1.3rem; color: var(--energy-ink); margin: 0; }
.sc-find__input { flex: 1; min-width: 240px; }
.sc-guide-btn {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  background: rgba(var(--orokin-rgb), 0.08);
  border: 1px solid rgba(var(--orokin-rgb), 0.45);
  cursor: pointer;
  padding: 9px 16px;
  font-family: 'Rajdhani', sans-serif;
  font-weight: 700;
  font-size: 0.82rem;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--gold-ink);
  clip-path: polygon(8px 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%, 0 8px);
}
.sc-guide-btn:hover { background: rgba(var(--orokin-rgb), 0.16); }

.sc-disclaimer { margin-top: 22px; }

/* ---- responsive ---- */
@media (max-width: 900px) {
  .sc-main { grid-template-columns: 1fr; }
  .sc-chart { position: static; }
  .sc-stats { grid-template-columns: repeat(2, 1fr); }
  /* The list is under the map here, where it stays after a world is picked. */
  .sc-worlds--phone { display: block; }
  .sc-panel:has(> .sc-panel__idle) { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .sc-sun-halo, .sc-stars circle, .sc-planet__ring, .sc-loading__orbit { animation: none !important; }
  .sc-planet:hover .sc-planet__pic { transform: none; }
}
</style>

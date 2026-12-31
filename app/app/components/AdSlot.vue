<!-- One ad unit. It reserves its height, asks for an ad only when the reader is near it, and gives
     the space back without moving what is on screen when Google has nothing to show.
     The way out of ads sits in the label row, outside the unit: AdSense forbids covering an ad. -->
<template>
  <div v-if="shown" ref="root" class="ad-slot" :class="`ad-slot--${placement}`">
    <span class="ad-slot__label">
      {{ t('adFree.label') }}
      <NuxtLink v-if="salesOpen" :to="localePath('/ad-free')" class="ad-slot__link" @click="trackAction('ad_free_open', { source: 'ad' })">
        {{ t('adFree.remove') }}
      </NuxtLink>
    </span>
    <ins
      v-if="near && viewer === 'ads'"
      ref="unit"
      class="adsbygoogle"
      :data-ad-client="ADSENSE_CLIENT"
      :data-ad-slot="AD_UNITS[placement]"
      :data-ad-format="placement === 'in-article' ? 'fluid' : 'auto'"
      :data-ad-layout="placement === 'in-article' ? 'in-article' : undefined"
      :data-full-width-responsive="placement === 'in-article' ? undefined : 'true'"
    />
  </div>
</template>

<script setup lang="ts">
import { AD_UNITS, ADSENSE_CLIENT, adsAllowedOn, type AdPlacement } from '~/utils/ads'

const props = defineProps<{ placement: AdPlacement }>()

const { t } = useI18n()
const localePath = useLocalePath()
const { trackAction } = useAnalytics()
const { viewer, adsLive, salesOpen } = useAdFree()

const enabled = adsLive && !!AD_UNITS[props.placement] && adsAllowedOn(useRoute().path)
const empty = ref(false)
const shown = computed(() => enabled && viewer.value !== 'free' && !empty.value)

const root = ref<HTMLElement | null>(null)
const unit = ref<HTMLElement | null>(null)
const near = ref(false)
let approach: IntersectionObserver | null = null
let answer: MutationObserver | null = null
let leaving: IntersectionObserver | null = null

/** Removes the box once it is off screen; above the reader, the page scrolls by what it lost. */
function giveBack() {
  const box = root.value
  if (!box) return
  leaving = new IntersectionObserver(([entry]) => {
    if (!entry || entry.isIntersecting) return
    leaving?.disconnect()
    const above = entry.boundingClientRect.top < 0
    const before = { height: document.documentElement.scrollHeight, y: window.scrollY }
    empty.value = true
    if (!above) return
    void nextTick(() => {
      // Browsers with scroll anchoring already did part or all of this.
      const lost = before.height - document.documentElement.scrollHeight
      const rest = lost - (before.y - window.scrollY)
      if (rest > 0) window.scrollBy({ top: -rest, behavior: 'instant' })
    })
  })
  leaving.observe(box)
}

onMounted(() => {
  if (!root.value) return
  approach = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return
    approach?.disconnect()
    near.value = true
  }, { rootMargin: '400px 0px' })
  approach.observe(root.value)
})

// The <ins> exists once: a second push for the same element is an error in Google's script.
watch(unit, (el) => {
  if (!el || answer) return
  answer = new MutationObserver(() => {
    if (el.getAttribute('data-ad-status') !== 'unfilled') return
    answer?.disconnect()
    giveBack()
  })
  answer.observe(el, { attributes: true, attributeFilter: ['data-ad-status'] })
  const host = window as unknown as { adsbygoogle?: unknown[] }
  try {
    (host.adsbygoogle = host.adsbygoogle || []).push({})
  } catch (error) {
    // Google's script throws here for its own reasons; the page goes on without this ad.
    console.warn('[ads]', error)
  }
})

onBeforeUnmount(() => {
  approach?.disconnect()
  answer?.disconnect()
  leaving?.disconnect()
})
</script>

<style scoped>
/* Google writes `min-height: 0 !important` inline on the parents of its unit, so the height is
   reserved by a pseudo-element: the box is as tall as the reserve or as label + ad. */
.ad-slot {
  display: grid;
  grid-template: auto 1fr / minmax(0, 1fr);
  width: 100%;
  margin: 28px auto;
  text-align: center;
  contain: layout;
}
.ad-slot::before {
  content: '';
  grid-area: 1 / 1 / 3 / 2;
  height: 300px;
  pointer-events: none;
}
.ad-slot__label {
  grid-area: 1 / 1;
  margin-bottom: 4px;
  font-size: 0.75rem;
  letter-spacing: 0.06em;
  color: var(--haze);
}
.ad-slot__link {
  display: inline-block;
  padding: 4px 6px;
  color: var(--gold-ink, var(--gold-ink));
}
.ad-slot .adsbygoogle {
  grid-area: 2 / 1;
  align-self: start;
  display: block;
  width: 100%;
}
@media (min-width: 960px) {
  .ad-slot::before { height: 280px; }
}
:global(html.ad-free .ad-slot) { display: none; }
</style>

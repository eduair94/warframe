<!--
  SiteReviews.vue — what people say of this site on Trustpilot: the latest
  reviews, good and bad, or an invitation while there are none. Renders nothing
  until the site has a Trustpilot page.
-->
<template>
  <section v-if="reviews" class="site-reviews an" :aria-labelledby="titleId">
    <header class="site-reviews__head">
      <div>
        <h2 :id="titleId">{{ t('siteReviews.title') }}</h2>
        <p>{{ reviews.total ? summary : t('siteReviews.none') }}</p>
      </div>
      <div class="site-reviews__actions">
        <v-btn
          v-if="reviews.total"
          variant="outlined"
          color="primary"
          :href="TRUSTPILOT.page"
          target="_blank"
          rel="noopener noreferrer"
          append-icon="mdi-open-in-new"
          @click="trackAction('trustpilot_click', { source: 'home', target: 'page' })"
        >
          {{ t('siteReviews.all') }}
        </v-btn>
        <v-btn
          variant="outlined"
          color="primary"
          :href="TRUSTPILOT.write"
          target="_blank"
          rel="noopener noreferrer"
          append-icon="mdi-open-in-new"
          @click="trackAction('trustpilot_click', { source: 'home', target: 'write' })"
        >
          {{ t('siteReviews.write') }}
        </v-btn>
      </div>
    </header>

    <v-slide-group v-if="reviews.latest.length" show-arrows class="site-reviews__list">
      <template #prev>
        <v-btn icon="mdi-chevron-left" variant="text" :aria-label="t('siteReviews.previous')" />
      </template>
      <template #next>
        <v-btn icon="mdi-chevron-right" variant="text" :aria-label="t('siteReviews.next')" />
      </template>
      <v-slide-group-item v-for="review in reviews.latest" :key="review.id">
        <!-- The slide group would take the arrow keys to move a focus these cards do not have. -->
        <figure class="site-review" @keydown.stop>
          <span class="site-review__stars" role="img" :aria-label="t('siteReviews.stars', { stars: review.stars })">
            <v-icon v-for="n in 5" :key="n" size="18" :icon="n <= review.stars ? 'mdi-star' : 'mdi-star-outline'" />
          </span>
          <blockquote :lang="review.lang">{{ review.text }}</blockquote>
          <figcaption>
            <span class="site-review__author">{{ review.author || t('siteReviews.anonymous') }}</span>
            <a :href="TRUSTPILOT.review(review.id)" target="_blank" rel="noopener noreferrer">
              <time :datetime="review.date">{{ formatRepositoryDate(review.date, locale) }}</time>, Trustpilot
            </a>
          </figcaption>
        </figure>
      </v-slide-group-item>
    </v-slide-group>
  </section>
</template>

<script setup lang="ts">
import { formatRepositoryDate } from '~/utils/guide-date'

const { t, locale } = useI18n()
const { trackAction } = useAnalytics()
const titleId = useId()

// The endpoint answers from memory, so this never holds the page back.
const { data } = useFetch('/api/site-reviews')
const reviews = computed(() => data.value?.reviews ?? null)

const summary = computed(() => {
  const { score, total } = reviews.value!
  const number = new Intl.NumberFormat(locale.value)
  return score
    ? t('siteReviews.summary', { score: number.format(score), total: number.format(total) })
    : t('siteReviews.latest')
})
</script>

<style scoped>
.site-reviews {
  margin: 0 0 20px;
  padding: 20px;
  background: linear-gradient(180deg, var(--deep) 0%, var(--dusk) 100%);
  border: 1px solid rgba(var(--orokin-rgb), 0.28);
  clip-path: polygon(14px 0, 100% 0, 100% calc(100% - 14px), calc(100% - 14px) 100%, 0 100%, 0 14px);
}
.site-reviews__head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}
.site-reviews__head > div:first-child { flex: 1 1 320px; min-width: 0; }
.site-reviews h2 { margin: 0; color: var(--gold-ink); font: 400 1.05rem/1.25 var(--font-display); }
.site-reviews__head p { margin: 4px 0 0; color: var(--silver); font-size: 0.9rem; line-height: 1.5; }
.site-reviews__actions { display: flex; flex-wrap: wrap; gap: 8px; }
.site-reviews__actions .v-btn { min-height: 44px; height: auto; padding-block: 8px; max-width: 100%; }
.site-reviews__actions :deep(.v-btn__content) { white-space: normal; }
.site-reviews__list { margin-top: 16px; }
.site-reviews__list :deep(.v-slide-group__content) { gap: 12px; }
.site-review {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 0;
  /* A second card peeks in on phones, which shows that the row moves. */
  width: min(320px, 66vw);
  white-space: normal;
  padding: 16px;
  background: var(--pit);
  border: 1px solid rgba(255, 255, 255, 0.09);
}
.site-review__stars { display: inline-flex; color: var(--orokin); }
.site-review blockquote {
  display: -webkit-box;
  overflow: hidden;
  margin: 0;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 5;
  line-clamp: 5;
  color: #e3e8f4;
  font-size: 0.95rem;
  line-height: 1.55;
  overflow-wrap: anywhere;
}
.site-review figcaption {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 2px 12px;
  margin-top: auto;
  color: #aeb5c9;
  font-size: 0.85rem;
}
.site-review__author { min-width: 0; overflow-wrap: anywhere; }
.site-review a { padding-block: 6px; color: var(--orokin); }
/* On phones the row is swiped; the arrows would take a third of its width. */
@media (max-width: 599px) {
  .site-reviews__list :deep(:is(.v-slide-group__prev, .v-slide-group__next)) { display: none; }
}
</style>

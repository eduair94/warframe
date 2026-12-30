<!-- The end of every page: where to go next, how to reach us, and who is behind the site.
     It closes with the double rule that ends an account in a ledger. -->
<template>
  <v-footer class="foot">
    <v-container class="foot__in">
      <nav class="foot__nav" :aria-label="t('nav.heading') + ' · Tenno Ledger'">
        <div v-for="group in footerGroups" :key="group.key">
          <h2 class="foot__title">{{ t(`nav.sections.${group.key}`) }}</h2>
          <ul class="foot__list">
            <li v-for="link in group.links" :key="link.to">
              <NuxtLink :to="localePath(link.to)" prefetch-on="interaction" class="foot__link" @click="trackAction('footer_nav_click', { to: link.to })">
                {{ t(`nav.items.${link.key}`) }}
              </NuxtLink>
            </li>
          </ul>
        </div>
      </nav>

      <div class="foot__help">
        <FeedbackLinks source="footer" />
        <span class="foot__mail" v-html="CONTACT_LINK" />
        <NuxtLink
          v-if="salesOpen && viewer !== 'free'"
          :to="localePath('/ad-free')"
          prefetch-on="interaction"
          class="foot__link foot__link--gold"
          @click="trackAction('ad_free_open', { source: 'footer' })"
        >
          <v-icon size="16" aria-hidden="true">mdi-star-four-points</v-icon>
          {{ t('adFree.offer') }}
        </NuxtLink>
      </div>

      <div class="foot__end">
        <p class="foot__legal">{{ t('footer.legal') }}</p>
        <ul class="foot__row">
          <li>Tenno Ledger &copy; {{ new Date().getFullYear() }}</li>
          <li><NuxtLink :to="localePath('/privacy')" prefetch-on="interaction" class="foot__link">{{ t('privacyPage.link') }}</NuxtLink></li>
          <li><NuxtLink :to="localePath('/terms')" prefetch-on="interaction" class="foot__link">{{ t('termsPage.link') }}</NuxtLink></li>
          <li><NuxtLink :to="localePath('/developers')" prefetch-on="interaction" class="foot__link">{{ t('nav.items.developers') }}</NuxtLink></li>
          <li>
            <a class="foot__link" href="https://github.com/eduair94/warframe" target="_blank" rel="noopener noreferrer" @click="trackAction('footer_star_click')">{{ t('star_on_github') }}</a>
          </li>
          <li v-if="DISCORD.invite">
            <a class="foot__link" :href="DISCORD.invite" target="_blank" rel="noopener noreferrer" @click="trackAction('discord_open', { source: 'footer' })">Discord</a>
          </li>
          <li v-if="onTrustpilot">
            <a class="foot__link" :href="TRUSTPILOT.page" target="_blank" rel="noopener noreferrer" @click="trackAction('trustpilot_click', { source: 'footer', target: 'page' })">Trustpilot</a>
          </li>
          <!-- A dedication, in the owner's own words: the same in every language. -->
          <li lang="en">
            Made with <v-icon size="14" color="#d98a8a" aria-label="love" role="img">mdi-heart</v-icon> by
            <a class="foot__link" href="https://www.linkedin.com/in/eduardo-airaudo/" target="_blank" rel="noopener noreferrer">Eduardo Airaudo</a>
            thinking about you T 💜
          </li>
        </ul>
      </div>
    </v-container>
  </v-footer>
</template>

<script setup lang="ts">
import { CONTACT_LINK } from '~/utils/contact'
import { DISCORD } from '~/utils/discord'
import { footerGroups } from '~/utils/site-nav'

const { t } = useI18n()
const localePath = useLocalePath()
const { trackAction } = useAnalytics()
const { viewer, salesOpen } = useAdFree()

// The link shows only once the site has a Trustpilot page. Its own key: the
// homepage reads the same endpoint for the reviews, the footer needs a yes or no.
const { data: onTrustpilot } = useFetch('/api/site-reviews', {
  key: 'on-trustpilot',
  transform: ({ reviews }) => reviews !== null,
})
</script>

<style scoped>
.foot {
  /* It closes the page: it never stretches. */
  flex: 0 0 auto;
  height: auto;
  padding: 0;
  border-top: 4px double var(--orokin-line);
  background: #0a0b14;
  color: var(--ink-dim);
  font-family: var(--font-hud);
  font-size: 1rem;
  line-height: 1.5;
}
.foot__in {
  display: grid;
  grid-template-columns: minmax(0, 3fr) minmax(0, 1fr);
  gap: 32px 48px;
  padding-block: 36px max(20px, env(safe-area-inset-bottom));
}
.foot__nav {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 28px 24px;
}
.foot__title,
.foot :deep(.fl__ask) {
  margin: 0 0 8px;
  color: var(--gold-ink);
  font-family: var(--font-display);
  font-size: 1rem;
  font-weight: 700;
  line-height: 1.4;
  letter-spacing: 0.02em;
}
.foot :deep(.fl__ask) { margin-bottom: 12px; }
.foot__list,
.foot__row {
  margin: 0;
  padding: 0;
  list-style: none;
}
.foot__link,
.foot__mail :deep(a) {
  color: #cdd2e4;
  text-decoration: none;
  text-underline-offset: 4px;
}
.foot__list .foot__link,
.foot__help > .foot__link,
.foot__mail :deep(a) {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 40px;
  overflow-wrap: anywhere;
}
.foot__link:hover,
.foot__mail :deep(a:hover) {
  color: var(--gold-ink);
  text-decoration: underline;
}
.foot__link--gold { color: var(--gold-ink); }
.foot__mail { display: block; margin-top: 8px; }
.foot__end {
  grid-column: 1 / -1;
  padding-top: 20px;
  border-top: 1px solid var(--line);
  font-size: 0.92rem;
}
.foot__legal { max-width: 75ch; margin: 0 0 8px; }
.foot__row { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 20px; }
.foot__row li { padding-block: 6px; }
.foot__row .foot__link { display: inline-block; padding-block: 2px; }

/* As wide as the boards above it (analytics.css). */
@media (width >= 1280px) {
  .foot__in { max-width: 1320px; }
}
@media (width < 960px) {
  .foot__in { grid-template-columns: minmax(0, 1fr); }
}
@media (width < 600px) {
  .foot__in { gap: 28px; padding-top: 28px; }
  .foot__nav { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .foot__list .foot__link { min-height: 44px; }
}
</style>

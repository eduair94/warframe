<!-- The offer to browse without ads, at the end of the main tools. Nothing for who already paid. -->
<template>
  <p v-if="salesOpen && viewer !== 'free'" class="ad-free-note">
    {{ t('adFree.note') }}
    <NuxtLink :to="localePath('/ad-free')" @click="trackAction('ad_free_open', { source: 'note' })">{{ t('adFree.offer') }}</NuxtLink>
  </p>
</template>

<script setup lang="ts">
const { t } = useI18n()
const localePath = useLocalePath()
const { trackAction } = useAnalytics()
const { viewer, salesOpen } = useAdFree()
</script>

<style scoped>
.ad-free-note {
  margin: 0;
  padding: 18px 26px;
  text-align: center;
  color: var(--silver);
}
.ad-free-note a {
  display: inline-block;
  padding: 4px 6px;
  color: var(--gold-ink);
}
</style>

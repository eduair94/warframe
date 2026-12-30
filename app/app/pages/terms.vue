<!-- /terms — terms of use. Copy: i18n/messages/terms.ts. Change UPDATED together with the text. -->
<template>
  <TextPage texts="termsPage" :sections="SECTIONS" :values="{ months: AD_FREE_MONTHS, days: REFUND_DAYS }">
    <template #lede>
      <p class="an-lede">{{ t('termsPage.updated', { date: updated }) }}</p>
    </template>
    <span v-html="t('termsPage.contact', { mail: CONTACT_LINK })" />
  </TextPage>
</template>

<script setup lang="ts">
import { AD_FREE_MONTHS, REFUND_DAYS } from '~/utils/ads'
import { CONTACT_LINK } from '~/utils/contact'

const UPDATED = '2026-12-30'
const SECTIONS = ['site', 'numbers', 'account', 'fair', 'api', 'assistant', 'alerts', 'plan', 'refunds', 'ideas', 'warranty', 'changes'] as const

const { t, locale } = useI18n()
const updated = computed(() => new Date(UPDATED).toLocaleDateString(locale.value, { dateStyle: 'long', timeZone: 'UTC' }))
</script>

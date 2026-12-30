<!-- /privacy — what the site stores and measures. Copy: i18n/messages/privacy.ts. -->
<template>
  <TextPage texts="privacyPage" :sections="SECTIONS">
    <a href="https://github.com/eduair94/warframe/issues" target="_blank" rel="noopener noreferrer">{{ t('privacyPage.contact') }}</a>
  </TextPage>
</template>

<script setup lang="ts">
const SECTIONS = ['browser', 'account', 'assistant', 'alerts', 'discord', 'feedback', 'analytics', 'ads', 'payments', 'errors', 'choices'] as const
const { t } = useI18n()
</script>

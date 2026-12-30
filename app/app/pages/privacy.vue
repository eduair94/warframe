<!-- /privacy — what the site stores and measures. Copy: i18n/messages/privacy.ts. -->
<template>
  <div class="an">
    <article class="an-console">
      <header class="an-hero">
        <div class="an-hero__text">
          <h1 class="an-title">{{ t('privacyPage.title') }}</h1>
          <p class="an-lede">{{ t('privacyPage.lede') }}</p>
        </div>
      </header>
      <section v-for="key in SECTIONS" :key="key" class="pv-section">
        <h2 class="pv-title">{{ t(`privacyPage.${key}Title`) }}</h2>
        <p class="pv-text">{{ t(`privacyPage.${key}Text`) }}</p>
      </section>
      <p class="pv-section pv-text">
        <a href="https://github.com/eduair94/warframe/issues" target="_blank" rel="noopener noreferrer">{{ t('privacyPage.contact') }}</a>
      </p>
    </article>
  </div>
</template>

<script setup lang="ts">
const SECTIONS = ['browser', 'account', 'assistant', 'alerts', 'discord', 'feedback', 'analytics', 'ads', 'payments', 'errors', 'choices'] as const
const { t } = useI18n()

onMounted(() => {
  nextTick(() => {
    const spinner = document.getElementById('spinner-wrapper')
    if (spinner) spinner.style.display = 'none'
  })
})
</script>

<style scoped>
.pv-section { padding: 16px 30px 8px; border-top: 1px solid var(--line); }
.pv-title { font-family: var(--font-display); font-size: 1.2rem; color: var(--gold-ink); margin-bottom: 8px; }
.pv-text { color: #cdd2e4; line-height: 1.7; max-width: 76ch; }
p.pv-section { padding-bottom: 24px; }
.pv-text a { color: var(--gold-ink); }
@media (max-width: 600px) {
  .pv-section { padding-left: 18px; padding-right: 18px; }
}
</style>

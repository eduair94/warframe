<!-- What a person accepts by signing in or paying. In a new tab, so that the form stays as it was. -->
<template>
  <i18n-t keypath="termsPage.accept" tag="span">
    <template #terms>
      <NuxtLink class="terms-note" :to="localePath('/terms')" target="_blank">{{ $t('termsPage.acceptLink') }}</NuxtLink>
    </template>
  </i18n-t>
</template>

<script setup lang="ts">
const localePath = useLocalePath()
</script>

<style scoped>
.terms-note { color: var(--gold-ink); }
</style>

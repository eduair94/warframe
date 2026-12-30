<template>
  <div class="d-inline-flex">
    <v-menu location="bottom end" :offset="8" max-height="min(70vh, 420px)">
      <template #activator="{ props }">
        <v-btn
          v-bind="props"
          variant="text"
          class="app-language-btn"
          :aria-label="`${shortCode} · ${currentLocale?.name}`"
          :title="currentLocale?.name"
        >
          {{ shortCode }}<v-icon>mdi-chevron-down</v-icon>
        </v-btn>
      </template>
      <v-list>
        <v-list-item
          v-for="item in availableLocales"
          :key="item.code"
          :lang="item.language"
          link
          :to="switchLocalePath(item.code)"
        >
          <v-list-item-title>{{ item.name }}</v-list-item-title>
        </v-list-item>
      </v-list>
    </v-menu>
  </div>
</template>

<script setup lang="ts">
const { locale, locales } = useI18n()
const switchLocalePath = useSwitchLocalePath()

const currentLocale = computed(() => locales.value.find((item) => item.code === locale.value))
// Use the localized script name for Chinese. Both BCP-47 tags would overflow
// the compact selector, and just “ZH” would hide which script is active.
const shortCode = computed(() => locale.value.startsWith('zh-')
  ? currentLocale.value?.name?.slice(0, 2)
  : locale.value.toUpperCase())

const availableLocales = computed(() =>
  locales.value.filter((i) => i.code !== locale.value),
)
</script>

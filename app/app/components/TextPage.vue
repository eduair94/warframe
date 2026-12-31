<!-- A page of short titled texts, two to a row: /privacy and /terms. `texts` is the namespace of its copy, with a
     title, a lede, and `<section>Title` + `<section>Text` for each section. -->
<template>
  <div class="an">
    <article class="an-console">
      <header class="an-hero">
        <div class="an-hero__text">
          <h1 class="an-title tp-name">{{ t(`${texts}.title`) }}</h1>
          <p class="an-lede">{{ t(`${texts}.lede`) }}</p>
          <slot name="lede" />
        </div>
      </header>
      <v-row class="tp-row">
        <v-col v-for="key in sections" :key="key" cols="12" md="6">
          <section class="an-block tp-box">
            <h2 class="tp-title">{{ t(`${texts}.${key}Title`) }}</h2>
            <p class="tp-text">{{ t(`${texts}.${key}Text`, values) }}</p>
          </section>
        </v-col>
      </v-row>
      <p class="tp-end"><slot /></p>
    </article>
  </div>
</template>

<script setup lang="ts">
withDefaults(defineProps<{ texts: string; sections: readonly string[]; values?: Record<string, string | number> }>(), {
  values: () => ({})
})
const { t } = useI18n()

onMounted(() => {
  nextTick(() => {
    const spinner = document.getElementById('spinner-wrapper')
    if (spinner) spinner.style.display = 'none'
  })
})
</script>

<style scoped>
/* German has titles of one long word. */
.tp-name { overflow-wrap: anywhere; hyphens: auto; }
.tp-row { padding: 16px 18px 8px; margin: 0; }
.tp-box { height: 100%; padding: 20px; }
.tp-title { font-family: var(--font-display); font-size: 1.15rem; color: var(--gold-ink); margin: 0 0 8px; }
.tp-text { color: var(--mist); line-height: 1.7; margin: 0; overflow-wrap: anywhere; }
.tp-end { padding: 8px 30px 24px; margin: 0; color: var(--mist); }
.tp-end :deep(a) { color: var(--gold-ink); }
@media (max-width: 600px) {
  .tp-row { padding-inline: 4px; }
  .tp-end { padding-inline: 18px; }
}
</style>

<!--
  /assistant — the AI assistant on its own page, with what it can look up and its limits.
  The same conversation as the bubble (`useAssistant`). The chat is made in the browser: the key and the history
  live there. The rest is drawn on the server, for whoever comes from a search engine.
-->
<template>
  <div class="an as">
    <div class="an-console">
      <header class="an-hero as-hero">
        <div class="an-hero__text">
          <div class="an-eyebrow">{{ t('assistant.page.eyebrow') }}</div>
          <h1 class="an-title">{{ t('assistant.page.title') }}</h1>
          <p class="an-lede">{{ t('assistant.page.lead') }}</p>
        </div>
      </header>

      <div class="as-desk">
        <ClientOnly>
          <LazyAssistantChat variant="page" />
          <template #fallback>
            <v-skeleton-loader type="heading, paragraph, list-item-two-line@3" color="transparent" />
          </template>
        </ClientOnly>
      </div>

      <section class="as-block">
        <h2>{{ t('assistant.page.whatTitle') }}</h2>
        <ul class="as-grid as-grid--4">
          <li v-for="[key, icon] in WHAT" :key="key" class="as-box">
            <v-icon size="22" color="primary">{{ icon }}</v-icon>
            {{ t(`assistant.page.what.${key}`) }}
          </li>
        </ul>
      </section>

      <section class="as-block">
        <h2>{{ t('assistant.page.howTitle') }}</h2>
        <div class="as-grid">
          <p v-for="key in HOW" :key="key" class="as-box">{{ t(`assistant.page.how.${key}`) }}</p>
        </div>
      </section>

      <section class="as-block">
        <h2>{{ t('assistant.page.mcpTitle') }}</h2>
        <div class="as-grid">
          <p class="as-box">{{ t('assistant.page.mcpBody') }}</p>
          <div class="as-box">
            <p class="as-mcp">
              <code>{{ mcpUrl }}</code>
              <CopyButton :value="mcpUrl" :label="t('assistant.page.mcpLabel')" />
            </p>
            <NuxtLink :to="localePath('/developers')">{{ t('assistant.page.mcpMore') }}</NuxtLink>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ASSISTANT } from '~/utils/assistant/site'

const WHAT = [
  ['prices', 'mdi-tag-outline'],
  ['relics', 'mdi-diamond-stone'],
  ['rivens', 'mdi-star-four-points-outline'],
  ['guides', 'mdi-book-open-page-variant'],
] as const
const HOW = ['engine', 'data', 'history', 'limits'] as const

const { t } = useI18n()
const localePath = useLocalePath()
const { track } = useAnalytics()
// The public address, also on the server: `useApiBase()` is the inner one there.
const mcpUrl = `${useRuntimeConfig().public.apiURL}${ASSISTANT.mcp}`

onMounted(() => {
  track('assistant_open')
  nextTick(() => {
    const spinner = document.getElementById('spinner-wrapper')
    if (spinner) spinner.style.display = 'none'
  })
})
</script>

<style scoped>
/* The title, the chat and the place to write fit in the first screen. */
.as-hero { padding-block: 16px; }
.as-hero .an-title { font-size: clamp(1.4rem, 1.1rem + 1.2vw, 2rem); }

.as-desk {
  height: clamp(520px, calc(100dvh - 232px), 860px);
  overflow: hidden;
  border-block: 1px solid var(--orokin-line);
}

.as-block { padding: 24px 30px 8px; }
.as-block:last-child { padding-bottom: 30px; }

.as-block h2 {
  margin-bottom: 12px;
  color: var(--gold-ink);
  font-family: var(--font-display);
  font-size: 1.25rem;
}

.as-grid {
  display: grid;
  gap: 12px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.as-box {
  display: grid;
  align-content: start;
  gap: 8px;
  min-width: 0;
  margin: 0;
  padding: 14px 16px;
  border: 1px solid var(--orokin-dim);
  border-radius: 6px;
  color: var(--mist);
  font-size: 1.05rem;
  line-height: 1.5;
}

.as-box a { color: var(--gold-ink); }

.as-mcp {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
}

.as-mcp code { overflow-wrap: anywhere; color: var(--energy); }

@media (width >= 700px) {
  .as-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}

@media (width >= 1100px) {
  .as-grid--4 { grid-template-columns: repeat(4, minmax(0, 1fr)); }
}

@media (width <= 600px) {
  .as-block { padding-inline: 16px; }
}
</style>

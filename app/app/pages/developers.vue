<!-- /developers — the public API, the MCP server, the Agent Skill and signed webhooks. Copy: i18n/messages/developers.ts. -->
<template>
  <div class="an">
    <article class="an-console">
      <header class="an-hero">
        <div class="an-hero__text">
          <div class="an-eyebrow">{{ t('developers.eyebrow') }}</div>
          <h1 class="an-title">{{ t('developers.title') }}</h1>
          <p class="an-lede">{{ t('developers.lede') }}</p>
          <div class="ac-cta">
            <nuxt-link class="ac-btn ac-btn--gold" :to="localePath('/account#api-keys')" @click="trackAction('developers_get_key')">
              <v-icon size="19">mdi-key-plus</v-icon><span>{{ t('developers.getKey') }}</span>
            </nuxt-link>
            <nuxt-link class="ac-btn ac-btn--ghost" :to="localePath('/assistant')">
              <v-icon size="19">mdi-creation</v-icon><span>{{ t('developers.tryChat') }}</span>
            </nuxt-link>
          </div>
        </div>
      </header>

      <div class="an-stats">
        <div v-for="(stat, index) in stats" :key="stat.label" class="an-stat">
          <div class="an-stat__num" :class="['', 'is-alt', 'is-gold', 'is-good'][index]">{{ stat.value }}</div>
          <div class="an-stat__lbl">{{ stat.label }}</div>
        </div>
      </div>

      <section id="connect" class="ac-sec">
        <h2 class="ac-sec__title">{{ t('developers.connect.title') }}</h2>
        <p class="ac-sec__lede">{{ t('developers.connect.lede') }}</p>
        <div class="dv-halves">
          <div v-for="app in apps" :key="app.key" class="an-block">
            <h3 class="an-block__lbl">{{ app.name }}</h3>
            <p class="ac-block__body">{{ t(`developers.connect.${app.key}`) }}</p>
            <CodeSample :code="app.code" :label="app.name" />
          </div>
        </div>
        <p class="dv-note">{{ t('developers.connect.keyInAddress') }}</p>
      </section>

      <section id="rest" class="ac-sec">
        <h2 class="ac-sec__title">{{ t('developers.rest.title') }}</h2>
        <p class="ac-sec__lede">
          {{ t('developers.rest.lede') }}
          <a class="ac-link" :href="`${api}/v1/openapi.json`" target="_blank" rel="noopener">OpenAPI 3.1 →</a>
        </p>
        <div class="dv-halves">
          <div class="an-block">
            <h3 class="an-block__lbl">{{ t('developers.rest.noKey') }}</h3>
            <CodeSample :code="publicSample" label="curl" />
          </div>
          <div class="an-block">
            <h3 class="an-block__lbl">{{ t('developers.rest.withKey') }}</h3>
            <CodeSample :code="keySample" label="curl" />
          </div>
        </div>

        <div v-if="reads.length" class="an-tablewrap dv-table">
          <table class="an-table">
            <thead>
              <tr>
                <th class="col-name">{{ t('developers.rest.what') }}</th>
                <th>REST</th>
                <th>MCP</th>
                <th>{{ t('developers.rest.key') }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="read in reads" :key="read.name">
                <td class="col-name" lang="en">{{ read.title }}</td>
                <td><code>{{ read.method }} {{ read.path }}</code></td>
                <td><code>{{ read.name }}</code></td>
                <td>{{ t(read.open ? 'developers.rest.free' : 'developers.rest.needed') }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section id="webhooks" class="ac-sec">
        <h2 class="ac-sec__title">{{ t('developers.webhooks.title') }}</h2>
        <p class="ac-sec__lede">
          {{ t('developers.webhooks.lede') }}
          <nuxt-link class="ac-link" :to="localePath('/account#alert-channels')">{{ t('developers.webhooks.setUp') }} →</nuxt-link>
        </p>
        <div class="dv-halves">
          <div class="an-block">
            <h3 class="an-block__lbl">{{ t('developers.webhooks.message') }}</h3>
            <CodeSample :code="WEBHOOK_BODY" label="JSON" />
          </div>
          <div class="an-block">
            <h3 class="an-block__lbl">{{ t('developers.webhooks.check') }}</h3>
            <CodeSample :code="WEBHOOK_CHECK" label="Node.js" />
          </div>
        </div>
        <p class="dv-note">{{ t('developers.webhooks.retries') }}</p>
      </section>

      <section class="ac-sec ac-sec--last">
        <h2 class="ac-sec__title">{{ t('developers.limits.title') }}</h2>
        <ul class="dv-list">
          <li>{{ t('developers.limits.visitor', { minute: n(LIMITS.visitor.perMinute), day: n(LIMITS.visitor.perDay), tools: n(LIMITS.visitorTools.perDay) }) }}</li>
          <li>{{ t('developers.limits.account', { minute: n(LIMITS.account.perMinute), day: n(LIMITS.account.perDay) }) }}</li>
          <li v-if="salesOpen">
            {{ t('developers.limits.supporter', { minute: n(LIMITS.supporter.perMinute), day: n(LIMITS.supporter.perDay) }) }}
            <nuxt-link class="ac-link" :to="localePath('/ad-free')">{{ t('adFree.offer') }} →</nuxt-link>
          </li>
          <li>{{ t('developers.limits.credit') }}</li>
          <li>{{ t('developers.limits.price') }}</li>
        </ul>
        <FeedbackLinks source="developers" />
      </section>
    </article>
  </div>
</template>

<script setup lang="ts">
import { API_LIMITS as LIMITS } from '~/utils/apiLimits'

const { salesOpen } = useAdFree()
import { WEBHOOK_BODY, WEBHOOK_CHECK, connectSamples } from '~/utils/developerSamples'

interface OpenApi { paths: Record<string, Record<string, { operationId: string, summary: string, security: object[] }>> }

const { t, n } = useI18n()
const localePath = useLocalePath()
const { trackAction } = useAnalytics()
const api = useRuntimeConfig().public.apiURL as string

// The table is the list that the API itself runs on, so it cannot fall behind.
const { data: reads, refresh } = await useFetch(`${useApiBase()}/v1/openapi.json`, {
  key: 'public-api-reads',
  transform: ({ paths }: OpenApi) => Object.entries(paths).flatMap(([path, verbs]) =>
    Object.entries(verbs).map(([verb, one]) => ({
      name: one.operationId,
      title: one.summary,
      path,
      method: verb.toUpperCase(),
      open: one.security.some(way => !Object.keys(way).length),
    }))),
  default: () => [],
})

const stats = computed(() => [
  { value: n(reads.value.length || 26), label: t('developers.stats.reads') },
  { value: n(LIMITS.account.perDay), label: t('developers.stats.calls') },
  { value: n(13), label: t('developers.stats.languages') },
  { value: '0', label: t('developers.stats.price') },
])
const apps = connectSamples(api)
const publicSample = `curl "${api}/v1/items/ash_prime_set"\ncurl "${api}/v1/search?q=serration"`
const keySample = `curl "${api}/v1/relics?refinement=radiant&limit=5" \\\n  -H "Authorization: Bearer YOUR_KEY"`

onMounted(() => {
  // The server may have built and kept the page while the API was starting.
  if (!reads.value.length) void refresh()
  nextTick(() => {
    const spinner = document.getElementById('spinner-wrapper')
    if (spinner) spinner.style.display = 'none'
  })
})
</script>

<style scoped src="~/assets/account-panels.css"></style>
<style scoped>
.ac-btn {
  text-decoration: none;
}
.dv-halves {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}
.dv-halves > .an-block {
  display: flex;
  flex-direction: column;
}
.dv-halves .code-sample {
  flex: 1;
}
.dv-note,
.dv-list {
  margin: 14px 0 0;
  color: var(--silver);
  font-family: 'Rajdhani', sans-serif;
  line-height: 1.6;
}
.dv-list {
  margin: 0 0 18px;
  padding-left: 20px;
}
.dv-table {
  margin-top: 18px;
}
.dv-table table {
  min-width: 0;
}
.dv-table :is(th, td) {
  text-align: left;
  white-space: normal;
}
.dv-table code {
  color: var(--energy-hi);
  font-size: 0.84rem;
  overflow-wrap: anywhere;
}
/* A phone reads four short facts better as a tile of three lines than as a table. */
@media (max-width: 760px) {
  .dv-table thead {
    position: absolute;
    clip-path: inset(50%);
  }
  .dv-table tr {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 2px 12px;
    padding: 10px 0;
    border-top: 1px solid var(--line);
  }
  .dv-table td {
    padding: 0;
    border: 0;
  }
  .dv-table td:nth-child(2),
  .dv-table td:nth-child(3) {
    grid-column: 1 / -1;
  }
  .dv-table td:nth-child(4) {
    grid-area: 1 / 2;
    color: var(--ink-dim);
    font-size: 0.78rem;
  }
  .dv-halves {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>

<template>
  <div class="answer">
    <!-- The HTML comes from `createMarkdown`: it drops raw HTML, pictures and links that are not http. -->
    <!-- eslint-disable-next-line vue/no-v-html -->
    <div class="answer__text" data-testid="assistant-answer" @click="onClick" v-html="html" />

    <template v-for="(block, index) in answer.blocks" :key="index">
      <figure v-if="block.kind === 'series'" class="answer__series">
        <figcaption>
          <span class="answer__name">{{ block.name }}</span>
          <span class="answer__detail">{{ t('assistant.priceByDay') }}</span>
        </figcaption>
        <PriceSpark
          :values="block.points.map(point => point.value)"
          :direction="directionOf(block.points)"
          :width="600"
          :height="72"
          :aria-label="t('assistant.priceByDay')"
        />
        <p class="answer__ends">
          <span v-for="point in [block.points[0]!, block.points.at(-1)!]" :key="point.date">{{ day(point.date) }} · <strong>{{ plat(point.value) }}</strong></span>
        </p>
      </figure>
      <ul v-else class="answer__cards">
        <li v-for="card in block.cards" :key="`${card.url} ${card.title}`">
          <NuxtLink :to="localePath(card.url)" class="answer__card">
            <span class="answer__kind">
              <v-icon size="14">{{ cardKind(card.url).icon }}</v-icon>
              {{ t(`assistant.card.${cardKind(card.url).key}`) }}
            </span>
            <span class="answer__name">{{ card.title }}</span>
            <span v-if="factsOf(card).length" class="answer__facts">
              <span v-for="fact in factsOf(card)" :key="fact">{{ fact }}</span>
            </span>
            <span v-if="card.date" class="answer__detail">{{ t('assistant.updated', { date: moment(card.date) }) }}</span>
          </NuxtLink>
        </li>
      </ul>
    </template>

    <p class="answer__meta">
      <CopyButton :value="answer.text" :label="t('assistant.copy')" />
      <span>
        <template v-if="families">{{ t('assistant.lookedIn', { places: families }) }}</template>
        <template v-if="saved"> {{ t('assistant.readAt', { date: moment(answer.at) }) }}</template>
      </span>
    </p>

    <ul v-if="canFollow && answer.followUps?.length" class="answer__next">
      <li v-for="question in answer.followUps" :key="question">
        <button type="button" @click="emit('ask', question)">{{ question }}</button>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import type { DayPoint, ResultCard } from '~/utils/assistant/cards'
import type { ChatAnswer } from '~/utils/assistant/chats'
import { createMarkdown } from '~/utils/assistant/markdown'
import { cardKind } from '~/utils/assistant/site'

/** One answer: the text of the model and, below, the records of the site it names. */
const props = defineProps<{
  answer: ChatAnswer
  /** From another visit: the prices are from that moment. */
  saved: boolean
  canFollow: boolean
}>()
const emit = defineEmits<{ ask: [question: string] }>()

const { t, locale } = useI18n()
const localePath = useLocalePath()
const markdown = createMarkdown(assistantSites())
const html = computed(() => markdown(props.answer.text))

const number = computed(() => new Intl.NumberFormat(locale.value, { maximumFractionDigits: 1 }))
const plat = (value: number) => `${number.value.format(value)}p`
/** A day of the history has no hour. At noon UTC it is the same day for almost everybody. */
const day = (date: string) => new Intl.DateTimeFormat(locale.value, { day: 'numeric', month: 'short' }).format(new Date(`${date}T12:00:00Z`))
/** In the hour of the reader: a price is of a moment. */
const moment = (at: string | number) => new Intl.DateTimeFormat(locale.value, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(at))

/** What the record says of itself. An ask, an average and a price are not the same, so each one has its words. */
const factsOf = (card: ResultCard): string[] => (['price', 'ask', 'ev', 'run', 'volume'] as const).flatMap((name) => {
  const value = card[name]
  return value ? [t(`assistant.fact.${name}`, { value: name === 'volume' ? number.value.format(value) : plat(value) })] : []
})
const directionOf = (points: DayPoint[]) => {
  const change = points.at(-1)!.value - points[0]!.value
  return change > 0 ? 'up' : change < 0 ? 'down' : 'flat'
}
const families = computed(() => (props.answer.families ?? []).map(family => t(`assistant.step.${family}`)).join(', '))

/** A link of the model to this site opens without a reload. */
function onClick(event: MouseEvent) {
  const link = (event.target as HTMLElement).closest<HTMLElement>('a[data-path]')
  if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.button) return
  event.preventDefault()
  void navigateTo(localePath(link.dataset.path!))
}
</script>

<style scoped>
.answer {
  display: grid;
  gap: 12px;
  min-width: 0;
}

.answer__text {
  min-width: 0;
  color: var(--ink);
  font-size: var(--chat-text, 1rem);
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.answer__text :deep(> :first-child) { margin-top: 0; }
.answer__text :deep(> :last-child) { margin-bottom: 0; }
.answer__text :deep(p) { margin: 0 0 12px; }

.answer__text :deep(ul),
.answer__text :deep(ol) {
  margin: 0 0 12px;
  padding-left: 22px;
}

.answer__text :deep(li + li) { margin-top: 4px; }

.answer__text :deep(h3),
.answer__text :deep(h4) {
  margin: 16px 0 8px;
  color: var(--gold-ink);
  font-size: 1.05rem;
  font-weight: 700;
}

.answer__text :deep(a) { color: var(--gold-ink); }

.answer__text :deep(code) {
  padding: 1px 4px;
  border-radius: 3px;
  background: var(--voidglass);
  font-size: 0.92em;
}

.answer__text :deep(pre) {
  margin: 0 0 12px;
  padding: 12px;
  overflow-x: auto;
  border-radius: 6px;
  background: var(--voidglass);
}

.answer__text :deep(.chat-table) {
  margin: 0 0 12px;
  overflow-x: auto;
}

.answer__text :deep(table) {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.95em;
}

.answer__text :deep(th),
.answer__text :deep(td) {
  padding: 4px 8px;
  border-bottom: 1px solid var(--orokin-dim);
  text-align: start;
  vertical-align: top;
  overflow-wrap: normal;
}

.answer__text :deep(th) { color: var(--gold-ink); font-weight: 700; }

.answer__series { margin: 0; }

.answer__series figcaption {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0 8px;
}

.answer__series :deep(.spark) { display: block; }

/* The drawing stretches to the column: `preserveAspectRatio` is `none`. */
.answer__series :deep(svg) {
  display: block;
  width: 100%;
  height: 72px;
}

.answer__series :deep(.spark__line) { vector-effect: non-scaling-stroke; }
/* Stretched, the dot of the last day would be an oval. */
.answer__series :deep(.spark__dot) { display: none; }

.answer__ends {
  display: flex;
  justify-content: space-between;
  margin: 4px 0 0;
  color: var(--ink-dim);
  font-size: 0.85rem;
}

.answer__ends strong { color: var(--ink); }

.answer__cards,
.answer__next {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
}

.answer__card {
  display: grid;
  align-content: start;
  gap: 2px;
  height: 100%;
  padding: 10px 12px;
  border: 1px solid var(--orokin-dim);
  border-radius: 6px;
  color: var(--ink);
  text-decoration: none;
  transition: border-color 0.15s ease;
}

.answer__card:hover { border-color: var(--energy); }

.answer__kind,
.answer__detail,
.answer__meta {
  color: var(--ink-dim);
  font-size: 0.85rem;
}

.answer__kind {
  display: flex;
  align-items: center;
  gap: 4px;
}

.answer__name {
  font-size: 1rem;
  font-weight: 700;
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.answer__facts {
  display: flex;
  flex-wrap: wrap;
  gap: 0 12px;
  color: var(--gold-ink);
  font-size: 0.95rem;
  font-variant-numeric: tabular-nums;
}

.answer__meta {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
}

.answer__next button {
  width: 100%;
  min-height: 40px;
  padding: 8px 12px;
  border: 1px solid var(--orokin-dim);
  border-radius: 6px;
  background: transparent;
  color: var(--gold-ink);
  font: inherit;
  font-size: 0.95rem;
  text-align: start;
  cursor: pointer;
}

.answer__next button:hover { background: var(--voidglass); }
.answer__card:focus-visible,
.answer__next button:focus-visible { outline: 2px solid var(--energy); outline-offset: 2px; }

@container (width >= 560px) {
  .answer__cards { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
</style>

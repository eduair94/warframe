<template>
  <v-dialog
    v-model="open"
    :max-width="maxWidth"
    :persistent="persistent"
    :aria-label="title"
  >
    <component
      :is="form ? 'form' : 'div'"
      class="vd"
      :class="`vd--${tone}`"
      data-clarity-mask="true"
      @submit.prevent="emit('submit')"
    >
      <header class="vd__head">
        <span class="vd__node" aria-hidden="true"></span>
        <div class="vd__headtext">
          <div v-if="eyebrow" class="vd__eyebrow">{{ eyebrow }}</div>
          <h2 class="vd__title">{{ title }}</h2>
        </div>
        <button v-if="!persistent" type="button" class="vd__close" :aria-label="closeLabel" @click="open = false">
          <v-icon>mdi-close</v-icon>
        </button>
      </header>
      <div class="vd__body"><slot /></div>
      <footer v-if="$slots.actions" class="vd__actions"><slot name="actions" /></footer>
      <footer v-if="$slots.note" class="vd__note"><slot name="note" /></footer>
    </component>
  </v-dialog>
</template>

<script setup lang="ts">
/** The Orokin dialog: cut corners, gold node, title and close. As a `form`, Enter sends it. */
withDefaults(defineProps<{
  title: string
  closeLabel: string
  eyebrow?: string
  tone?: 'gold' | 'danger'
  maxWidth?: number | string
  /** Only the buttons close it: for something that is shown once. */
  persistent?: boolean
  form?: boolean
}>(), { eyebrow: undefined, tone: 'gold', maxWidth: 460 })
const emit = defineEmits<{ submit: [] }>()
const open = defineModel<boolean>({ default: false })
useReturnFocus(open)
</script>

<style scoped>
.vd {
  --vd-line: rgba(200, 168, 92, 0.32);
  --vd-rule: rgba(200, 168, 92, 0.22);
  --vd-node: #c8a85c;
  --vd-glow: rgba(200, 168, 92, 0.7);
  --vd-eyebrow: #8f95ab;
  background: linear-gradient(180deg, var(--deep) 0%, var(--night) 100%);
  border: 1px solid var(--vd-line);
  clip-path: polygon(16px 0, 100% 0, 100% calc(100% - 16px), calc(100% - 16px) 100%, 0 100%, 0 16px);
  color: var(--ink);
  display: flex;
  flex-direction: column;
  max-height: 92vh;
}
.vd--danger {
  --vd-line: rgba(217, 138, 138, 0.34);
  --vd-rule: rgba(217, 138, 138, 0.24);
  --vd-node: #d98a8a;
  --vd-glow: rgba(217, 138, 138, 0.7);
  --vd-eyebrow: #d98a8a;
}
.vd__head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 18px 20px 14px;
  border-bottom: 1px solid var(--vd-rule);
}
.vd__node {
  width: 11px;
  height: 11px;
  background: var(--vd-node);
  transform: rotate(45deg);
  box-shadow: 0 0 12px var(--vd-glow);
  flex: none;
}
.vd__headtext {
  flex: 1;
  min-width: 0;
}
.vd__eyebrow {
  font-family: 'Rajdhani', sans-serif;
  text-transform: uppercase;
  letter-spacing: 0.2em;
  font-size: 0.75rem;
  color: var(--vd-eyebrow);
}
.vd__title {
  font-family: 'Cinzel', serif;
  font-size: 1.24rem;
  color: var(--gold-ink);
  line-height: 1.15;
  margin: 0;
}
.vd__close {
  display: grid;
  place-items: center;
  min-width: 40px;
  min-height: 40px;
  margin: -8px -10px -8px 0;
  border: 0;
  background: none;
  color: var(--slate);
  flex: none;
}
.vd__close:hover {
  color: var(--gold-ink);
}
.vd__body {
  padding: 18px 20px 6px;
  overflow-y: auto;
}
.vd__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 10px;
  padding: 14px 20px 18px;
}
.vd__note {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 14px 20px;
  margin-top: 10px;
  border-top: 1px solid var(--vd-rule);
  color: var(--slate);
  font-family: 'Rajdhani', sans-serif;
  font-size: 0.76rem;
  line-height: 1.4;
}
</style>

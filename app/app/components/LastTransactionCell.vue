<template>
  <div>
    <component
      :is="clickable || showIcon ? 'button' : 'div'"
      v-if="lastCompleted"
      :type="clickable || showIcon ? 'button' : undefined"
      :class="{ 'last-transaction-cell': clickable || showIcon }"
      @click="$emit('click')"
    >
      {{ fixPrice(lastCompleted.avg_price) }}
      <i v-if="showIcon" class="mdi mdi-information-outline v-icon v-icon--size-small text-primary notranslate" aria-hidden="true" />
    </component>
    <div v-else>-</div>
  </div>
</template>

<script lang="ts">
import { defineComponent, type PropType } from 'vue';

interface LastCompleted {
  datetime: string;
  volume: number;
  avg_price: number;
  min_price: number;
  max_price: number;
  open_price: number;
  closed_price: number;
}

export default defineComponent({
  name: 'LastTransactionCell',
  emits: ['click'],
  props: {
    lastCompleted: {
      type: Object as PropType<LastCompleted | null>,
      default: null,
    },
    showIcon: {
      type: Boolean,
      default: false,
    },
    clickable: {
      type: Boolean,
      default: false,
    },
  },
  methods: {
    fixPrice(price: number): number {
      if (!price) return 0;
      return Math.round(price * 100) / 100;
    },
  },
});
</script>

<style scoped>
.last-transaction-cell {
  padding: 0;
  border: 0;
  background: none;
  font: inherit;
  cursor: pointer;
  text-decoration: underline;
  color: var(--gold-ink);
}
</style>

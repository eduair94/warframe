<!-- A column header that sorts: a real button inside the <th>, so the keyboard reaches it. -->
<template>
  <th scope="col" class="sort-th" :class="{ 'is-sorted': dir }" :aria-sort="dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none'">
    <button type="button" class="sort-th__btn" @click="emit('sort')">
      <slot></slot><span class="sort-th__mark" aria-hidden="true">{{ dir === 'asc' ? '▲' : dir === 'desc' ? '▼' : '⇅' }}</span>
    </button>
  </th>
</template>

<script setup lang="ts">
/** `dir`: the direction of the active column; null for the others. */
defineProps<{ dir: 'asc' | 'desc' | null }>()
const emit = defineEmits<{ sort: [] }>()
</script>

<style scoped>
.sort-th { white-space: nowrap; }
.sort-th__btn {
  padding: 4px 0;
  border: 0;
  background: none;
  cursor: pointer;
  font: inherit;
  letter-spacing: inherit;
  text-transform: inherit;
  text-align: inherit;
  color: inherit;
}
.sort-th__btn:hover,
.is-sorted .sort-th__btn { color: var(--gold-ink); }
.sort-th__mark { margin-left: 4px; font-size: 0.8em; }
</style>

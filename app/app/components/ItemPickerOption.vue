<!-- One option of an item typeahead (/portfolio, /vault, /goals, /ledger): the
     current thumbnail and the localized name. `item` is the row the page put in
     `:items`; since Vuetify 4 the `#item` slot hands it over directly. -->
<template>
  <v-list-item v-bind="itemProps" role="option" :title="item.name">
    <template #prepend>
      <v-avatar size="28" :rounded="rounded">
        <v-img :src="itemThumb({ urlName: item.url_name, itemName: item.item_name, thumb: item.thumb })" />
      </v-avatar>
    </template>
  </v-list-item>
</template>

<script setup lang="ts">
withDefaults(
  defineProps<{
    item: { url_name: string; item_name: string; name: string; thumb?: string }
    /** The slot's `props`: selection state, click handler and list position. */
    itemProps: Record<string, unknown>
    rounded?: string
  }>(),
  { rounded: '0' },
)

const { itemThumb } = useItemThumb()
</script>

<template>
  <v-dialog v-model="dialog" max-width="90vw" :fullscreen="mobile" @click:outside="close">
    <v-card>
      <v-card-title class="d-flex justify-space-between align-center">
        {{ t('components.itemCompare.title') }}
        <v-btn icon :aria-label="t('components.itemCompare.close')" @click="close">
          <v-icon>mdi-close</v-icon>
        </v-btn>
      </v-card-title>
      <v-card-text>
        <v-data-table v-model:sort-by="sortBy" mobile-breakpoint="sm" :headers="compareHeaders" :items="props.items ?? []" hide-default-footer class="elevation-1">
          <template #item.item_name="{ item, index }">
            <div class="d-flex justify-start align-center py-2">
              <img class="mr-3" width="40px" :alt="localItemName(item)" :src="'https://warframe.market/static/assets/' + item.thumb" />
              <a
                class="no_link text-white"
                target="_blank"
                :href="'https://warframe.market/items/' + item.url_name"
                @click="onMarketLink(item, index)"
                >{{ localItemName(item) }}</a
              >
            </div>
          </template>
          <template #item.market.buy="{ item }">
            {{ fixPrice(item.market.buy) }}
          </template>
          <template #item.market.sell="{ item }">
            {{ fixPrice(item.market.sell) }}
          </template>
          <template #item.market.diff="{ item }">
            {{ spreadOf(item.market) ?? '—' }}
          </template>
          <template #item.market.buyAvg="{ item }">
            {{ fixPrice(item.market.buyAvg) }}
          </template>
          <template #item.market.sellAvg="{ item }">
            {{ fixPrice(item.market.sellAvg) }}
          </template>
          <template #item.market.avg_price="{ item }">
            {{ fixPrice(item.market.avg_price) }}
          </template>
          <template #item.market.last_completed="{ item }">
            <LastTransactionCell :last-completed="item.market.last_completed" />
          </template>
        </v-data-table>
      </v-card-text>
      <v-card-actions>
        <v-spacer></v-spacer>
        <v-btn color="primary" variant="text" @click="close">{{ t('components.itemCompare.close') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
import { useDisplay } from 'vuetify';
import LastTransactionCell from './LastTransactionCell.vue';

const { t } = useI18n();
const { mobile } = useDisplay();
const { localItemName } = useLocalizedName();
const { trackMarketOpen } = useAnalytics();

const dialog = defineModel<boolean>({ required: true });
useReturnFocus(dialog);

const props = defineProps<{
  items?: any[];
  headers?: { title: string; key: string; [k: string]: any }[];
}>();

// The dialog has its own order: without it, the price columns of the main table ask the main table.
const sortBy = ref<{ key: string; order: 'asc' | 'desc' }[]>([]);
const inThisOrder = (h: { key: string; [k: string]: any }) =>
  h.sort ? { ...h, sort: (a: any, b: any) => h.sort(a, b, sortBy.value.find((s) => s.key === h.key)?.order) } : h;

const compareHeaders = computed(() => {
  // The parent hands us the full main-table header set. Drop the columns this
  // dialog has no cell slot for: tags/priceUpdate/drops.
  const allowed = [
    'item_name',
    'market.buy',
    'market.sell',
    'market.buyAvg',
    'market.sellAvg',
    'market.avg_price',
    'market.last_completed',
    'market.diff',
    'market.volume',
  ];
  return (props.headers ?? []).filter((h) => allowed.includes(h.key)).map(inThisOrder);
});

function close() {
  dialog.value = false;
}

// Explicit on top of the delegated outbound_click: only this handler knows WHICH
// item was opened and that it came from the comparison dialog rather than a row.
function onMarketLink(item: any, index?: number) {
  trackMarketOpen(item.item_name, {
    position: typeof index === 'number' ? index + 1 : undefined,
    source: 'compare_dialog',
  });
}

function fixPrice(price: number) {
  if (!price) return '—';
  return Math.round(price * 100) / 100;
}
</script>

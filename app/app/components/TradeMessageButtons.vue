<template>
  <div class="trade-message-buttons">
    <p class="text-caption text-grey mb-1">
      {{ $t('components.trade.disclaimer') }}
    </p>
    <div class="d-flex flex-wrap gap-10">
      <v-btn size="small" variant="outlined" color="green" :disabled="!sellPrice" @click="copy('sell')">
        <v-icon start size="small">mdi-content-copy</v-icon>
        {{ $t('components.trade.copyWts') }}
      </v-btn>
      <v-btn size="small" variant="outlined" color="blue" :disabled="!buyPrice" @click="copy('buy')">
        <v-icon start size="small">mdi-content-copy</v-icon>
        {{ $t('components.trade.copyWtb') }}
      </v-btn>
      <span v-if="copiedKey" role="status" class="text-caption text-green align-self-center">{{ $t('components.trade.copied') }}</span>
    </div>
    <ManualCopy v-if="refused" :key="refused.attempt" class="mt-2" :value="refused.text" :label="$t(refused.key === 'sell' ? 'components.trade.copyWts' : 'components.trade.copyWtb')" />
  </div>
</template>

<script lang="ts">
import { defineComponent } from 'vue';

export default defineComponent({
  name: 'TradeMessageButtons',
  props: {
    itemName: { type: String, required: true },
    sellPrice: { type: Number, default: 0 },
    buyPrice: { type: Number, default: 0 },
  },
  // Options API component, so the analytics helper is resolved here and exposed
  // on the instance - useAnalytics() reads the route and cannot run from a method.
  setup() {
    const { trackTradeCopy } = useAnalytics();
    return { trackTradeCopy, ...useCopyMessage() };
  },
  methods: {
    buildMessage(direction: 'sell' | 'buy'): string {
      // WTS/WTB is the standard shorthand Warframe traders use in-game -
      // this mirrors that convention so the message pastes in unedited.
      const price = direction === 'sell' ? this.sellPrice : this.buyPrice;
      const verb = direction === 'sell' ? 'WTS' : 'WTB';
      return `${verb} ${this.itemName} :platinum: ${price} (price check warframe.market)`;
    },
    async copy(direction: 'sell' | 'buy') {
      if (!await this.copyMessage(direction, this.buildMessage(direction))) return;
      this.trackTradeCopy(this.itemName, {
        side: direction === 'sell' ? 'wts' : 'wtb',
        price: direction === 'sell' ? this.sellPrice : this.buyPrice,
      });
    },
  },
});
</script>

<style scoped>
.gap-10 {
  gap: 10px;
}
</style>

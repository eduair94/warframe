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
      <span v-if="copied" role="status" class="text-caption text-green align-self-center">{{ $t('components.trade.copied') }}</span>
    </div>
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
    return { trackTradeCopy };
  },
  data() {
    return { copied: false };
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
      const message = this.buildMessage(direction);
      try {
        if (navigator.clipboard) {
          await navigator.clipboard.writeText(message);
        } else {
          // Fallback for browsers without the async Clipboard API
          const el = document.createElement('textarea');
          el.value = message;
          el.style.position = 'fixed';
          el.style.opacity = '0';
          document.body.appendChild(el);
          el.select();
          document.execCommand('copy');
          document.body.removeChild(el);
        }
        this.trackTradeCopy(this.itemName, {
          side: direction === 'sell' ? 'wts' : 'wtb',
          price: direction === 'sell' ? this.sellPrice : this.buyPrice,
        });
        this.copied = true;
        setTimeout(() => {
          this.copied = false;
        }, 2000);
      } catch (e) {
        // Clipboard permission denied or unavailable - nothing else to do
      }
    },
  },
});
</script>

<style scoped>
.gap-10 {
  gap: 10px;
}
</style>

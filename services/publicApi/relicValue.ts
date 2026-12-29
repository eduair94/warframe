/**
 * Expected value of opening a relic, the same way the site's pages compute it (app/app/composables/useRelicValue.ts; a
 * test compares both). The composable depends on Vue, so the API cannot import it at run time.
 */
export const REFINEMENTS = ["intact", "radiant"] as const;
export type Refinement = (typeof REFINEMENTS)[number];

const CHANCES: Record<Refinement, Record<string, number>> = {
  intact: { common: 25.33, uncommon: 11, rare: 2 },
  radiant: { common: 16.67, uncommon: 20, rare: 10 },
};
/** Trades in 48 h at which a drop counts for half: a price nobody pays is not a gain. */
const HALF_VOLUME = 10;

export interface Reward {
  item_name: string;
  url_name?: string;
  rarity: string;
  chance?: number;
  price: number;
  avgPrice?: number;
  volume?: number;
  vaulted?: boolean;
}

/** The drop tables label many 25.33 % commons "Uncommon": the chance decides, the label is only a fallback. */
export function rarityOf(reward: Pick<Reward, "rarity" | "chance">): string {
  const chance = Number(reward.chance);
  if (!(chance > 0)) return String(reward.rarity || "").toLowerCase();
  return Object.entries(CHANCES.intact).reduce((best, one) => (Math.abs(chance - one[1]) < Math.abs(chance - best[1]) ? one : best))[0];
}

export const chanceOf = (reward: Reward, refinement: Refinement): number => CHANCES[refinement][rarityOf(reward)] || 0;

/** Platinum per opened relic, each drop discounted by how often it is traded. */
export function relicValue(rewards: Reward[], refinement: Refinement): number {
  return rewards.reduce((sum, reward) => {
    const volume = Number(reward.volume) || 0;
    const worth = Number(reward.avgPrice) || Number(reward.price) || 0;
    return sum + (chanceOf(reward, refinement) / 100) * worth * (volume / (volume + HALF_VOLUME));
  }, 0);
}

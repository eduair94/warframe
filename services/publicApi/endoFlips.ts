import { creditsFromRankToMax, endoFromRankToMax, isEndoRankableMod } from "../EndoCost";
import { itemRef, round } from "./market";

export const ENDO_REVIEW =
  "Buy at the lowest ask, sell at the lowest ask of a maxed copy. A maxedVolume48h under 5 means that the sale may take days.";

/**
 * The best rank to buy a mod at and max it, as the /endo page shows it by default (app/app/composables/useEndoValue.ts
 * `evalFlip`; a test compares both). Null when no rank gains platinum.
 */
export function flipRow(mod: any) {
  const { flip } = mod;
  if (!flip || !isEndoRankableMod(mod.url_name, mod.tags)) return null;
  const sellAt = Number(flip.ranks?.find((rung: any) => rung.rank === flip.maxRank)?.ask) || 0;
  let best: { rank: number; buyAt: number; endo: number; profit: number; rate: number } | null = null;
  for (const rung of flip.ranks ?? []) {
    const endo = endoFromRankToMax(flip.rarity, rung.rank, flip.maxRank);
    const profit = sellAt - rung.ask;
    if (!(rung.ask > 0) || endo <= 0 || profit <= 0) continue;
    const rate = (profit / endo) * 1000;
    if (!best || rate > best.rate) best = { rank: rung.rank, buyAt: rung.ask, endo, profit, rate };
  }
  if (!best) return null;
  return {
    ...itemRef(mod),
    buyRank: best.rank,
    buyAt: best.buyAt,
    maxRank: flip.maxRank as number,
    sellAt,
    profit: round(best.profit),
    endo: best.endo,
    credits: creditsFromRankToMax(flip.rarity, best.rank, flip.maxRank),
    platinumPer1000Endo: round(best.rate, 2),
    maxedVolume48h: Number(flip.maxed?.volume) || 0,
  };
}

import type { WarframeItem } from '~/stores/items'

/** One card of <StartPicks>. */
export interface StartPick {
  id: string
  name: string
  thumb: string
  /** The page it opens. Without one, the card is a button and the page listens to `pick`. */
  to?: string
  note?: string
}

/** Fills whole rows in four, three and two columns; a phone shows the first twelve. */
export const START_PICKS = 24

/** The items people buy the most, among those somebody sells right now. */
export function mostSold(items: WarframeItem[], count = START_PICKS): WarframeItem[] {
  const volume = (i: WarframeItem) => Number(i.market?.volume) || 0
  return items
    .filter((i) => Number(i.market?.sell) > 0)
    .sort((a, b) => volume(b) - volume(a))
    .slice(0, count)
}

interface RivenWeapon {
  auctionCount?: number | null
  minBuyout?: number | null
}

/** Weapons with the most auctions. The count stops at 100, so the dearest cheapest riven breaks the tie. */
export function mostAuctioned<T extends RivenWeapon>(weapons: T[], count = START_PICKS): T[] {
  return weapons
    .filter((w) => Number(w.auctionCount) > 0)
    .sort((a, b) => Number(b.auctionCount) - Number(a.auctionCount) || (Number(b.minBuyout) || 0) - (Number(a.minBuyout) || 0))
    .slice(0, count)
}

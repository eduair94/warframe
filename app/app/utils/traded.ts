/** Sales in 48 hours below which a price move says more about one seller than about the market:
 *  an emote nobody bought read "+19898%" because its only seller asked for 9999. */
const MIN_SALES = 5

/** Whether enough people paid for this item to put its price in a headline or at the top of a board. */
export function isTraded(row: { volume?: number | null }): boolean {
  return Number(row.volume) >= MIN_SALES
}

/** Sort callback: what really trades first, then the order of the board. */
export function tradedFirst<T extends { volume?: number | null }>(order: (a: T, b: T) => number) {
  return (a: T, b: T) => Number(isTraded(b)) - Number(isTraded(a)) || order(a, b)
}

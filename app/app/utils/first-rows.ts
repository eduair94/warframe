import type { WarframeItem } from '~/stores/items'

/** Rows of the first page of the home table. */
export const FIRST_ROWS = 50
const POPULAR_SETS = 3

const volumeOf = (item: WarframeItem) => Number((item.market as { volume?: number } | undefined)?.volume) || 0

/**
 * The rows the home table opens with: the most traded ones, in the order the table itself gives them.
 * Vuetify prepares and sorts every row it receives, several times during a server render: with the whole
 * catalogue (3 800 items) each render of the home stopped the server for four seconds, and with it every other page.
 */
export function mostTraded(items: readonly WarframeItem[], count: number): WarframeItem[] {
  return [...items].sort((a, b) => volumeOf(b) - volumeOf(a)).slice(0, count)
}

/** The Prime sets offered under the search box of the home. */
export function popularPrimeSets(items: readonly WarframeItem[]): WarframeItem[] {
  return mostTraded(items.filter((item) => item.item_name.endsWith(' Prime Set') && volumeOf(item) > 0), POPULAR_SETS)
}

/** The rows somebody marked or opened, as they are in a newer list. One that is no longer in it stays as it was. */
export function sameRows(kept: readonly WarframeItem[], list: readonly WarframeItem[]): WarframeItem[] {
  const slugs = new Set(kept.map((item) => item.url_name))
  const now = new Map(list.filter((item) => slugs.has(item.url_name)).map((item) => [item.url_name, item]))
  return kept.map((item) => now.get(item.url_name) ?? item)
}

/**
 * All that the home shows before anybody touches it, in the order of the catalogue. The other 3 950 items were 93 %
 * of the document (350 of 376 KB): on a slow line they kept the styles and the picture of the page waiting.
 */
export function openingItems(items: readonly WarframeItem[]): WarframeItem[] {
  const shown = new Set([...mostTraded(items, FIRST_ROWS), ...popularPrimeSets(items)])
  return items.filter((item) => shown.has(item))
}

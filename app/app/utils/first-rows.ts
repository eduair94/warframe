import type { WarframeItem } from '~/stores/items'

/**
 * The rows the home table opens with: the most traded ones, in the order the table itself gives them.
 * Vuetify prepares and sorts every row it receives, several times during a server render: with the whole
 * catalogue (3 800 items) each render of the home stopped the server for four seconds, and with it every other page.
 */
export function mostTraded(items: readonly WarframeItem[], count: number): WarframeItem[] {
  const volume = (item: WarframeItem) => Number((item.market as { volume?: number } | undefined)?.volume) || 0
  return [...items].sort((a, b) => volume(b) - volume(a)).slice(0, count)
}

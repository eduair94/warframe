/** The colour of a drop, as the game paints its rarities. */
export function rarityColor(rarity?: string | null): string {
  switch ((rarity || '').toLowerCase()) {
    case 'legendary': return 'var(--energy)'
    case 'rare': return 'var(--gold-ink)'
    case 'uncommon': return 'var(--silver-tier)'
    default: return 'var(--bronze-tier)'
  }
}

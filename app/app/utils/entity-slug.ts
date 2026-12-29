type EntityKind = 'set' | 'relic'

/**
 * The page address a visitor meant by another way of writing it: spaces, capitals,
 * dashes, a missing `_set` / `_relic`, or a pasted warframe.market link. Null when the
 * address is already right or no such item is in the catalogue, so a redirect always
 * ends on a page that exists.
 */
export function meantSlug(kind: EntityKind, written: string | undefined, known: Array<{ url_name?: string }>): string | null {
  if (!written) return null
  const slugs = new Set(known.map((item) => item.url_name))
  if (slugs.has(written)) return null
  const pasted = written.match(/warframe\.market\/(?:[a-z-]+\/)?items\/([^/?#]+)/i)?.[1]
  const slug = (pasted ?? written)
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  return [slug, `${slug}_${kind}`].find((candidate) => slugs.has(candidate)) ?? null
}

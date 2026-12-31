import type { MaybeRefOrGetter } from 'vue'

/**
 * Set, relic and Baro pages report in-game prices. Google requires an offer,
 * review or rating for product snippets. These pages provide none of those.
 * Describe the page and keep its platinum figure as a separate measurement.
 */
interface MarketItemLdInput {
  name: MaybeRefOrGetter<string>
  description: MaybeRefOrGetter<string>
  image?: MaybeRefOrGetter<string | undefined>
  /** Reference platinum price, when one exists for this entity. */
  plat?: MaybeRefOrGetter<number | undefined>
  platLabel?: MaybeRefOrGetter<string | undefined>
}

export function useMarketItemLd(input: MarketItemLdInput): void {
  const origin = useSiteOrigin()
  const route = useRoute()

  useHead(() => {
    const name = toValue(input.name)
    if (!name) return {}

    const node: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'ItemPage',
      name,
      description: toValue(input.description) || undefined,
      url: origin + route.path,
    }

    const image = toValue(input.image)
    if (image) node.image = image

    const plat = toValue(input.plat)
    if (typeof plat === 'number' && plat > 0) {
      node.mentions = {
        '@type': 'PropertyValue',
        name: toValue(input.platLabel) || 'Platinum price (Warframe Market)',
        value: Math.round(plat * 100) / 100,
      }
    }

    return {
      script: [
        {
          type: 'application/ld+json',
          innerHTML: JSON.stringify(node).replace(/</g, '\\u003c'),
        },
      ],
    }
  })
}

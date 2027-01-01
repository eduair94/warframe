import research from './tools.research.json'

// Per-tool deep-research data (Reddit / YouTube / Trustpilot / community feedback),
// gathered from real external sources and baked at build time (see
// scripts/enrich-tools flow / the research workflow). Keyed by tool slug.
// English source content. useLocalizedResearch loads editorial snapshots from
// tools.research.locales; page chrome uses the `toolDetail.*` i18n namespace.

export type Tier = 'essential' | 'recommended' | 'situational' | 'niche' | 'avoid'
export type Sentiment = 'positive' | 'mixed' | 'negative'
export type SafetyRating = 'safe' | 'caution' | 'risky'

export interface RedditRef {
  title: string
  url: string
  subreddit?: string
  snippet?: string
  sentiment: Sentiment
}
export interface YoutubeRef {
  title: string
  url: string
  channel?: string
}
export interface OtherReview {
  source: string
  url: string
  snippet?: string
  rating?: string | null
}
export interface Trustpilot {
  rating: number | null
  reviewCount: number | null
  url: string
}

export interface ToolResearch {
  slug: string
  oneLiner: string
  overview: string
  keyFeatures: string[]
  bestFor: string
  pros?: string[]
  cons?: string[]
  reddit?: RedditRef[]
  youtube?: YoutubeRef[]
  trustpilot?: Trustpilot | null
  otherReviews?: OtherReview[]
  sentimentSummary: string
  safety: { rating: SafetyRating; notes: string }
  tier: Tier
  tierReason: string
  dataConfidence: 'high' | 'medium' | 'low'
}

export const RESEARCH = research as unknown as Record<string, ToolResearch>

export function getResearch(slug: string): ToolResearch | undefined {
  return RESEARCH[slug]
}

/** Where to install the app: the store pages already gathered as its reviews. */
export function appStores(tool?: Pick<ToolResearch, 'otherReviews'>): { name: string; url: string }[] {
  const stores: Record<string, string> = { 'play.google.com': 'Google Play', 'apps.apple.com': 'App Store' }
  return (tool?.otherReviews || []).flatMap(({ url }) => {
    const name = stores[new URL(url).hostname]
    return name ? [{ name, url }] : []
  })
}

/** Rank order for the "best tools" guide and tier badges (lower = higher tier). */
export const TIER_ORDER: Record<Tier, number> = {
  essential: 0,
  recommended: 1,
  situational: 2,
  niche: 3,
  avoid: 4,
}

export function researchedSlugs(): string[] {
  return Object.keys(RESEARCH)
}

/** This site's own tool slug (see the self-listing in tools.source.json). */
export const SELF_SLUG = 'warframe-market-analytics'

export interface SelfRelation {
  /** enhancer = we add a layer on top of that tool; alternative = overlapping feature. */
  type: 'enhancer' | 'alternative'
  /** The most relevant page of THIS site to send the reader to (locale-prefixed at render). */
  href: string
  /** Key of the sentence in `toolDetail.self.reasons`. */
  reason: string
}

/**
 * Cross-references from other tools to THIS site. On a related tool's detail
 * page we surface a transparent "enhance / alternative" callout linking to the
 * most relevant part of our own app. Only genuine overlaps are listed.
 */
export const SELF_RELATIONS: Record<string, SelfRelation> = {
  'warframe-market': {
    type: 'enhancer',
    href: '/',
    reason: 'market',
  },
  'wfm-price-history': {
    type: 'alternative',
    href: '/',
    reason: 'history',
  },
  'quantframe': {
    type: 'alternative',
    href: '/flip',
    reason: 'flip',
  },
  'warframe-appraiser': {
    type: 'alternative',
    href: '/comparison',
    reason: 'sets',
  },
  'tenno-market': {
    type: 'alternative',
    href: '/relics-value',
    reason: 'relicsDucats',
  },
  'semlar-rivencalc': {
    type: 'alternative',
    href: '/riven-value',
    reason: 'riven',
  },
  'rivenradar': {
    type: 'alternative',
    href: '/riven-value',
    reason: 'riven',
  },
  'morrowshore-riven': {
    type: 'alternative',
    href: '/riven-value',
    reason: 'riven',
  },
  'webutilitykit-riven': {
    type: 'alternative',
    href: '/riven-value',
    reason: 'riven',
  },
  'relic-finder': {
    type: 'alternative',
    href: '/relics-value',
    reason: 'relics',
  },
  'wf-relic-tracker': {
    type: 'alternative',
    href: '/relic-farming',
    reason: 'relicRuns',
  },
  'relicarium': {
    type: 'alternative',
    href: '/relics-value',
    reason: 'relicPayout',
  },
  'droptable-wf': {
    type: 'alternative',
    href: '/star-chart',
    reason: 'dropMap',
  },
  'warframe-drop-optimizer': {
    type: 'alternative',
    href: '/star-chart',
    reason: 'missions',
  },
}

export function selfRelation(slug: string): SelfRelation | undefined {
  return SELF_RELATIONS[slug]
}

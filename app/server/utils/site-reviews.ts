/** What people say of this site on Trustpilot, as the pages show it. */
export interface SiteReview {
  id: string
  author: string
  stars: number
  text: string
  /** ISO date of publication. */
  date: string
  /** Language it was written in, for the `lang` attribute. */
  lang: string
}
export interface SiteReviews {
  /** 1 to 5, or null while nobody has written. */
  score: number | null
  /** Every review Trustpilot counts, not only the ones here. */
  total: number
  /** The most recent, good and bad alike. */
  latest: SiteReview[]
}

const SHOWN = 12
const MINUTE = 60_000

type Loose = Record<string, any>
const object = (value: unknown): Loose => (value && typeof value === 'object' ? (value as Loose) : {})
const words = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '')
const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0)

/** Trustpilot builds a missing title from the first words of the text, cut with "…". */
function withTitle(title: string, text: string): string {
  if (!title || text.startsWith(title.replace(/…$/, '').trimEnd())) return text
  if (!text) return title
  return `${title}${/[.!?…]$/.test(title) ? '' : '.'} ${text}`
}

function readReview(raw: unknown): SiteReview[] {
  const review = object(raw)
  const text = withTitle(words(review.title), words(review.text))
  const published = Date.parse(words(object(review.dates).publishedDate))
  const validStars = Number.isInteger(review.rating) && review.rating >= 1 && review.rating <= 5
  if (!/^[a-z0-9]+$/i.test(words(review.id)) || !text || review.isPending || !validStars || Number.isNaN(published)) return []
  return [{
    id: review.id,
    author: words(object(review.consumer).displayName),
    stars: review.rating,
    text,
    date: new Date(published).toISOString(),
    lang: words(review.language) || 'en',
  }]
}

/** Null when the answer is not a company page. One unreadable review is left out, not all of them. */
export function parseSiteReviews(payload: unknown): SiteReviews | null {
  const { businessUnit, reviews } = object(object(object(payload).data).pageProps)
  if (!businessUnit || !Array.isArray(reviews)) return null
  const latest = reviews.flatMap(readReview).sort((a, b) => b.date.localeCompare(a.date))
  // The published count can lag behind the list.
  const total = Math.max(count(businessUnit.numberOfReviews), latest.length)
  return { total, score: (total && count(businessUnit.trustScore)) || null, latest: latest.slice(0, SHOWN) }
}

/**
 * Answers at once with the last reviews read and refreshes them behind the
 * request, so Trustpilot can never delay or break a page. A failed read keeps
 * the last good answer. "No page for this domain" (404) hides the section, but
 * a page already known has to be missing twice in a row.
 */
export function createSiteReviewsReader(fetchJson: () => Promise<unknown>, now: () => number = Date.now) {
  let known: SiteReviews | null = null
  let missing = 0
  let nextRead = 0
  let pending: Promise<void> | undefined

  const refresh = () => {
    pending ??= Promise.resolve().then(fetchJson).then((payload) => {
      const reviews = parseSiteReviews(payload)
      if (!reviews) throw new Error('Unreadable Trustpilot answer')
      known = reviews
      missing = 0
      nextRead = now() + 30 * MINUTE
    }).catch((error) => {
      const noPage = object(error).statusCode === 404
      if (!noPage) console.warn('[site-reviews] Trustpilot read failed:', object(error).statusCode ?? object(error).message)
      missing = noPage ? missing + 1 : 0
      if (missing >= 2) known = null
      nextRead = now() + (noPage && !known ? 30 : 5) * MINUTE
    }).finally(() => { pending = undefined })
    return pending
  }

  return {
    refresh,
    current(): SiteReviews | null {
      if (now() >= nextRead) void refresh()
      return known
    },
  }
}

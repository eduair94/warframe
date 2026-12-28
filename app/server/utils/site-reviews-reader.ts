import { createSiteReviewsReader } from './site-reviews'

/** The one reader of this process: the boot plugin fills it and the endpoint answers from it. */
export const siteReviewsReader = createSiteReviewsReader(() =>
  $fetch(useRuntimeConfig().trustpilotReader, { timeout: 20_000, retry: 0 }))

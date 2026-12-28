// `reviews: null` = this site has no Trustpilot page (or it was never read), so
// the pages show neither the section nor the link.
export default defineEventHandler(() => ({ reviews: siteReviewsReader.current() }))

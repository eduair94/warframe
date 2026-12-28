const DOMAIN = 'warframe-app.digitalshopuy.com'

/** This site on Trustpilot. These addresses are errors until its page exists there. */
export const TRUSTPILOT = {
  page: `https://www.trustpilot.com/review/${DOMAIN}`,
  write: `https://www.trustpilot.com/evaluate/${DOMAIN}`,
  review: (id: string) => `https://www.trustpilot.com/reviews/${id}`,
}

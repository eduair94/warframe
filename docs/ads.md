# Ads and paid ad removal

Income: Google AdSense units, and one payment (PayPal or crypto) that removes them for an account and adds extras.

## Turn ads on

1. AdSense → Sites: `tennoledger.com` is approved ("Ready"). `app/public/ads.txt` and the
   `google-adsense-account` meta tag (`app/nuxt.config.ts`) are already live for the review.
2. Privacy & messaging in AdSense has a published European consent message for the site. Google does
   not serve personalized ads there without one.
3. `AD_UNITS` (`app/app/utils/ads.ts`) holds the two units, `tl-content-end` and `tl-in-article`. An empty id shows nothing.
4. Set `ADS_LIVE_SINCE` in `ecosystem.config.js` to that day (`"2027-01-15"`) and deploy.

`ADS_LIVE_SINCE` also starts the clock of what people paid before: do not move it later once ads run.

## Where and when

- `components/AdSlot.vue`: one unit after each page's content (default layout) and up to two inside a
  guide (`GuideArticle.vue`). None on account, ad-free, privacy or error pages.
- `plugins/ads.client.ts` loads Google's script after the first real interaction, never for automated
  browsers or paying accounts. The AdSense account also serves other sites of the owner: invalid
  traffic here hurts them all, so never click or reload own ads to test.
- A unit reserves its height, and an empty one gives it back only while it is off screen.

## Paid ad removal

`/ad-free` sells twelve months for USD 5, 10 or 20 (same time for every amount), once, without renewal.

- Rules: `services/adFreeRules.ts`. PayPal: `services/PaypalClient.ts`. Crypto: `services/NowpaymentsClient.ts`. Flow: `services/AdFreeService.ts`.
  Orders and payments: `warframe-adfree-orders`, `warframe-adfree-payments`, apart from the account
  document, so `/me/delete` does not erase them.
- The period is always recomputed from every approved payment. A refund or a dispute lost in PayPal
  takes back its own months through the webhook; there is nothing to edit by hand.
- Only the provider's API answer counts, never the return address or the webhook's body.
- NOWPayments has a minimum per coin. On 2026-12-29: Bitcoin, Ethereum and Litecoin under USD 3; the others between
  USD 9.7 and 14.6. The page rounds that to USD 20 (`adFree.cryptoHelp`); measure again with `GET /v1/min-amount` if buyers complain.
- The NOWPayments keys belong to an account that another product also uses: rotating them there means updating the two
  secrets of this repository too.
- Crypto: the transfers of one order add up, and 95 % of the price is enough (exchange rates move while a
  transfer travels). Less leaves the order as `partial`. So does a failed payment that did receive coins: the page asks the
  buyer to write before sending more. The quote of a payment stays open up to 7 days and we count the coins against
  it, so a late transfer can be worth less than the price: accepted, it is a few dollars at most. NOWPayments does not tell us of money sent back
  outside its own refunds: take those months back by hand only if it matters.

What the payment adds (nothing that was free is behind it; the Warframe content policy does not allow it):

| Extra | Free account | Paid period | Where |
| --- | --- | --- | --- |
| Ads | yes | none | `useAdFree.ts` |
| Weekly summary | no | on, with a switch in `/account` | `services/alerts/weekly.ts` |
| Alert mails a day (65 for the whole site, shared by all) | 5 | 20 | `apiLimits.ts` `SUPPORTER`, `services/alerts/senders.ts` |
| API and MCP | 60 a minute, 5,000 a day | 300 and 50,000 | `apiLimits.ts` `API_LIMITS` |
| API keys | 5 | 20 | `apiLimits.ts` `SUPPORTER` |
| Mark on the account menu | no | yes | `AccountMenu.vue` |

A method works when its GitHub Actions secrets are complete:

| Secret | Where |
| --- | --- |
| `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET` | developer.paypal.com → Apps & Credentials → Live |
| `PAYPAL_WEBHOOK_ID` | same app → Webhooks → `https://warframe.digitalshopuy.com/payments/paypal/webhook` |
| `NOWPAYMENTS_API_KEY`, `NOWPAYMENTS_IPN_SECRET` | NOWPayments → Settings → API keys and Instant payment notifications. Its notices go to `/payments/nowpayments/webhook`; the address travels with each invoice |

PayPal webhook events: `CHECKOUT.ORDER.APPROVED`, `PAYMENT.CAPTURE.COMPLETED`, `.PENDING`, `.DENIED`,
`.REFUNDED`, `.REVERSED`. The deploy writes the complete sets to `.env.payments`, and `ecosystem.config.js`
tells the site which methods to offer. Without any, the header button and the notes stay hidden and
`/ad-free` says that payments are not open.

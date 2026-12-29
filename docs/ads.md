# Ads and paid ad removal

Income: Google AdSense units, and one PayPal payment that removes them for an account.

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

- Rules: `services/adFreeRules.ts`. PayPal: `services/PaypalClient.ts`. Flow: `services/AdFreeService.ts`.
  Orders and payments: `warframe-adfree-orders`, `warframe-adfree-payments`, apart from the account
  document, so `/me/delete` does not erase them.
- The period is always recomputed from every approved payment. A refund or a dispute lost in PayPal
  takes back its own months through the webhook; there is nothing to edit by hand.
- Only PayPal's API answer counts, never the return address or the webhook's body.

It needs three GitHub Actions secrets, from a PayPal REST app of its own:

| Secret | Where |
| --- | --- |
| `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET` | developer.paypal.com → Apps & Credentials → Live |
| `PAYPAL_WEBHOOK_ID` | same app → Webhooks → `https://warframe.digitalshopuy.com/payments/paypal/webhook` |

Webhook events: `CHECKOUT.ORDER.APPROVED`, `PAYMENT.CAPTURE.COMPLETED`, `.PENDING`, `.DENIED`,
`.REFUNDED`, `.REVERSED`. The deploy writes the three to `.env.payments`; without them the header button
and the notes stay hidden and `/ad-free` says that payments are not open.

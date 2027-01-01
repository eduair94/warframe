# Analytics (GA4, Clarity, Sentry, IndexNow)

Property: **G-HD4PTPEGPP** (replaced `G-F97PNVRMRF` on 2026-07-19).
Google Ads tag `AW-972399920` is unchanged and still fires its own page view on load.

Wiring lives in three places:

| File | Role |
| --- | --- |
| `app/nuxt.config.ts` (`gtag` block) | tag ids. GA4 is configured with `send_page_view: false` on purpose — see below. |
| `app/app/composables/useAnalytics.ts` | the only place event names and parameter shapes are defined. |
| `app/app/plugins/analytics.client.ts` | everything global: page views, outbound clicks, scroll depth, exceptions, web vitals, user properties. |

## Why page_view is sent manually

`nuxt-gtag` v3 has **no router integration**. The gtag tag's automatic page view only fires on the hard
page load, so before this setup every client-side navigation in this SPA — i.e. almost all of the traffic
across 30+ tool pages — never reached GA4. The plugin now emits `page_view` on `app:mounted` and on every
`page:finish`, with `send_to` pinned to the GA4 property, and the tag's own automatic view is disabled so
the landing page is not double-counted.

## Sign-in links

Both tags stay off for the document if its referrer contains a sign-in code.
Clarity also skips the entire visit that starts with a sign-in link.

Analytics queues only the origin and path for that page view.
It waits for Vue Router to remove the code from the address and history.
If the visitor leaves the code on the Back button, Analytics stays off for that document.
Ordinary campaign links keep their parameters.

## Global events (no per-page code)

| Event | Params | Fires when |
| --- | --- | --- |
| `page_view` | `page_path`, `page_location`, `page_title`, `page_referrer`, `tool`, `locale` | first render + every route change |
| `outbound_click` | `link_url`, `link_domain`, `link_target`, `link_text`, `page_path`, `tool` | any click on an external `<a>` (delegated, capture phase) |
| `scroll_depth` | `percent_scrolled` (25/50/75/90), `page_path`, `tool` | per route, pages taller than 400px only |
| `exception` | `description`, `fatal`, `page_path` | Vue errors, app errors, unhandled rejections |
| `web_vitals` | `metric_name` (LCP/CLS/INP), `metric_value`, `metric_delta`, `metric_id`, `metric_rating`, `navigation_type`, `page_path`, `tool` | when Google's `web-vitals` library reports a metric, including visibility changes and bfcache restores |

Core Web Vitals use the [official measurement library](https://github.com/GoogleChrome/web-vitals),
loaded after hydration. Document metrics retain their navigation URL instead of being attributed to
whichever SPA route is open when the tab is hidden. CLS uses session windows and preserves three decimal
places, including zero; INP uses interaction measurements rather than the single longest event.
Reports can repeat as a metric changes: group by `metric_id` and use its latest value, or sum its deltas;
do not count each report as a separate visit. Measurements before this change used an approximation and
should not be compared directly with the new series.

Tag initialization restores Nuxt context for delayed callbacks. Events recorded before the data layer
exists are buffered (maximum 50) and flushed after initialization. Verify this with
`npm --prefix app run test:analytics`. Sessions closed before the deferred tag loads may still be lost;
client analytics also depends on browser blocking and is not a complete server traffic count.

`link_target` buckets the destination: `warframe_market`, `wiki`, `drop_tables`, `youtube`, `github`,
`reddit`, `social`, `external_tool`.

User properties (user-scoped, set once per session): `app_locale`, `display_mode`
(`standalone` = installed PWA vs `browser`), `viewport_class` (`mobile`/`tablet`/`desktop`).

## Interaction events

Every event carries `tool` — the first path segment with the locale prefix stripped (`/es/flip` → `flip`,
`/set/ash-prime-set` → `set`, `/` → `home`). That is what makes a single parameterized event usable across
all 30+ pages instead of one event name per page.

| Event | Key params | Meaning |
| --- | --- | --- |
| `search` | `search_term`, `results_count`, `has_results` | any item/guide/tool search. `has_results:false` = content gap |
| `select_item` | `item_name`, `placement` | an item was picked from a list/picker |
| `view_item` | `item_name`, plus page context | an item's detail rendered (set ledger, relic EV) |
| `filter_apply` | `filter_name`, `filter_value` | every filter, toggle, chip, switch, basis and refinement change |
| `sort_change` | `sort_by`, `sort_dir` | table/list sorting |
| `calc_run` | `calc_kind`, context | a calculator produced a result from a user change |
| `tool_action` | `action`, context | page-specific actions (nav clicks, refresh, expand, retry, …) |
| `dialog_open` | `dialog`, `item_name` | drop locations, order book, relic details, price history, guide |
| **`market_open`** | `item_name`, `placement`, `position` | **primary conversion** — user leaves for warframe.market |
| **`trade_message_copy`** | `item_name`, `side`, `price` | in-game whisper copied = intent to trade. Counted only when the copy worked (since 2027-01-01); a refusal is the `tool_action` event `copy_refused` |
| `watchlist_add` / `watchlist_remove` | `item_name`, `placement`, `category` | successful local additions and removals |
| `alert_create` / `alert_update` / `alert_delete` / `alert_fire` | `target`, `direction`, `item_name` | price-alert funnel |
| `push_subscribe` / `push_unsubscribe` / `push_denied` / `push_error` | `result` | Web Push opt-in funnel |
| `pwa_prompt` / `pwa_accepted` / `pwa_dismissed` / `pwa_ios_hint` | `platform` | install funnel |
| `tour_start` / `tour_complete` / `tour_skip` | `tour`, `trigger` | driver.js onboarding |
| `begin_checkout` / `purchase` | `value`, `currency`, `payment_type` (paypal or crypto on `begin_checkout` only), `transaction_id` | supporter payment on /ad-free (GA4 recommended events). The `tool_action` event `ad_free_open` includes the `placement` (header, note, ad or footer). `donate_click` ended in December 2026 |
| `share` | `method` | social/share links |
| `locale_change` | `locale_from`, `locale_to` | which translations actually get used |
| `content_engage` | `action`, `content_id`, `guide_slug`, `target_route`, `placement` | guides, FAQ, videos, creators, tool directory |

`market_open` and `outbound_click` both fire for a warframe.market link.
`outbound_click` measures site-wide outbound volume. `market_open` adds the item, placement and position.

Use `placement` for the control that triggered an event. The event layer maps older callers' `source` to `placement`.
GA4 uses `source` for traffic attribution. Older reports can show interface labels like `table` as traffic sources.

## GA4 setup still required in the UI

Custom parameters are **not** reportable until registered as custom dimensions (Admin → Custom definitions).
These were registered on 2026-12-28, so reports have them from that day on. Add a new parameter there too:

`tool`, `item_name`, `source`, `filter_name`, `filter_value`, `sort_by`, `action`, `dialog`, `calc_kind`,
`position`, `side`, `result`, `metric_name`, `metric_rating`, `link_target`, `content_id`, `locale_to`,
`guide_slug`, `target_route`, `placement`, `provider`, `description`.

User-scoped dimensions: `app_locale`, `display_mode`, `viewport_class`.

Key events (conversions), marked the same day: `market_open`, `trade_message_copy`, `watchlist_add`, `alert_create`,
`push_subscribe`, `pwa_accepted`, `begin_checkout`, `purchase`.

Most `direct` sessions from China on desktop Chrome
show no engagement (6,334 sessions, 2 engaged in 28 days): read reports with engaged sessions, not sessions.

GA4 limits enforced in `useAnalytics.ts`: event name ≤40 chars, param name ≤40, param value ≤100 chars,
≤25 params per event; empty/NaN values are dropped, numbers rounded to 2 decimals
(3 decimals for `metric_value` and `metric_delta`).

## Account, API and feedback

All of these are `tool_action` with an `action`:

- `feedback_open` (`kind=suggestion|bug`, `placement`) and `feedback_sent` (`kind`). Never the text or the address.
- `developers_get_key`: the key button of `/developers`. `api_key_create` (`write`) and `api_key_delete`: keys of an account.
- AI chat (events of their own, with `tool`): `assistant_open`, `assistant_connect` (`provider`), `assistant_question`
  (`n`: which question of the conversation), `assistant_signin_prompt` and `assistant_error` (`code`). Never the question
  or the answer, and `outbound_click` skips the links of an answer.
- `alert_channel_on`, `alert_channel_off`, `alert_channel_test` (`channel`): email, Discord, Telegram, webhook, RSS.

## Market discovery and repeat visits

- `tool_action` with `action=home_shortcut` identifies the chosen tool via `target_route`.
  Guide links use `content_engage` with `action=guide_link_click`, the guide slug, and
  `placement=inline|related|prose`. Internal destinations omit locale, query and fragment.
  Count a click separately from the next page view. Prose coverage starts with this release.
- `watchlist_add` identifies a first successful save per item via `placement=home|set|relic|portfolio|baro`.
  A second click on a saved item emits `tool_action` with `action=watchlist_alert_open`.
  The destination emits `alert_deeplink` as an action with a boolean `found`.
- `alert_create` is the first armed condition. Changing conditions emits `alert_update`.
  Removing the last condition or deleting an armed item emits `alert_delete`.
  Quantity edits and unchanged saves are excluded. Compare pre-release counts cautiously.
- `filter_apply` with `filter_name=watchlist` and `filter_value=true` measures intentional
  reuse of the saved list. The market search event counts submissions only.

See [the growth audit](market-growth-audit.md) for the retention cohort and comparison windows.

## Adding an event

Add a helper to `useAnalytics.ts` (or use `track(name, params)` for a one-off), then call it from the
component. Rules: never emit inside a computed/watcher that re-runs on the 2-minute catalogue poll, debounce
text inputs (≥600 ms), keep parameters low-cardinality, and never send user-supplied text other than
`search_term`.

## Microsoft Clarity

`app/app/plugins/clarity.client.ts` loads it on the first interaction; `utils/clarity-policy.ts` decides who is
left out: bots, Global Privacy Control, the EEA, the UK and Switzerland (by time zone; unknown counts as inside),
and page loads from a sign-in link. It never starts on `/account`, but a recording that began elsewhere goes on
there, so account markup carries `data-clarity-mask`. The key events above and `exception`
are mirrored as Clarity events, name only. The project id (`Warframe`) is set for `warframe-app` in
`ecosystem.config.js`.

## Sentry (project `warframe`)

Errors only, from three places, told apart by the `runtime` tag: `browser`
(`app/app/plugins/error-reporting.client.ts`), `nitro` (`app/server/plugins/error-reporting.ts`), `api` and
`live` (`services/ErrorReporting.ts`). The DSN is set in `ecosystem.config.js` only, so dev, tests and CI report
nothing. The browser downloads the SDK only after an error, reports five different ones per page load at most (each once a day per browser),
and skips bots, network failures and extensions. Servers send each error once an hour, twenty at most. There
are no source maps (build memory), so use the `component`, `lifecycle`, `page` and `route` tags.

`/privacy` tells visitors all of the above in 13 languages: change both together.

## IndexNow

After a deploy, `scripts/indexnow.mjs` sends Bing, Yandex and the rest the pages whose own content files
changed, in every language the sitemap lists. Test with
`node scripts/indexnow.mjs <base> <head> --dry-run`.

# Market discovery and repeat visits

Audit date: 2026-12-12 (Montevideo). Baseline revision: `b97d42e`.

## What a visitor could do before this change

The public Spanish homepage showed a market table and one guide promotion. A visitor
could inspect an item, follow an external market link or go to the portfolio and
search for the same item again. Returning from the portfolio sent every item to a
set URL, including mods and relics. There was no saved-items filter on the market.

A read of the public API found 3,990 items. Of these, 1,563 had a positive
`maxRank`. The compact catalogue omitted this field. The rank control could
therefore appear only after a full catalogue refresh. These counts vary over time.

## Priorities and changes

| Priority | Evidence from the baseline | Release change | Check |
| --- | --- | --- | --- |
| High | English and Spanish sitemaps each contained 1,642 unique locations and omitted both the mission and foundry roots. The public roots returned 200 with self-canonicals. | Include both roots for all 13 locales. Show public category counts and a mastery guide link in the initial Foundry HTML. | Check exact root membership, uniqueness and account exclusions per locale. |
| High | Spanish set, relic, mission and best-tools pages overrode localized metadata with English. All 451 mission rows lacked enemy level, type and faction. | Reuse localized copy and real item, drop and rotation data. Omit unavailable level and faction columns and remove unsupported promises. | Inspect title, description, canonical and alternate links for catalogue and detail pages. |
| High | Price searches required a second lookup to save an item. | Search changes update results, with explicit reset on empty results. Save from the market, set or relic and reopen the saved item to configure an alert. Filter the market to watched items. Reflect changes across tabs and preserve edits during sign-in. | Save, reload, filter and edit in a clean browser. An existing entry must retain its quantity and thresholds. |
| High | The Spanish portfolio document was 3,784,992 bytes after HTTP decompression. It embedded the entire market history even for a first visit. | Render the portfolio without serializing price history. Request history after a saved item exists. Keep edits intact when charts finish loading. | Compare decoded HTML bytes under the same locale. Separately inspect browser requests with an empty and a populated list. |
| High | Mod and relic notifications linked to set pages. Editing one target reset all delivery flags. | Link to the localized item search or correct detail page and only reset the condition being edited. | Check notification destinations, escaping and duplicate delivery in the evaluator without sending live notifications. |
| High | Spanish Foundry and Vault documents were 4,718,506 and 3,776,029 decoded bytes. Foundry used the history response only for its sell price, already in the catalogue for all 285 marketable entries checked. | Reuse market asks for Foundry. Load Vault history when the first holding exists. Link non-set items to the correct destination on both pages. | Compare initial bytes and inspect prices before and after catalogue refresh. Check empty, newly populated and imported vaults. |
| Medium | The 120-second poll and focus handler still ran on guide and directory pages. | Skip price reads on content routes, deduplicate overlapping reads, refresh on return to market and carry rank data through hydration. | Simulate navigation, foregrounding, backgrounding and an empty catalogue. |
| Medium | The previous alert event counted quantity edits as conversions. Guide links lacked a stable destination across languages. | Count saved threshold transitions. Record the source, placement and internal route of guide clicks without query strings. | Validate events against actual saves and consecutive page views. |

## Verification

The first deployment (4e108cf) returned 200 for the 20 English and Spanish
routes sampled, with one H1 per page. All 13 public sitemaps had 1,644 distinct
locations, including both missing hubs, with no account root. Spanish market
links in initial HTML increased from 36 to 54. The Spanish portfolio document
measured 1,169,351 decoded bytes, down 69% from the baseline.

A 390 px browser test saved an item, opened the correct editor and stored only
the chosen price target without a permission prompt. The production desktop
test retained the saved item after reload and the filter returned that item.
The last column initially needed 82 px of horizontal scrolling at 1,366 px.
Reducing cell padding on laptop screens fit all columns in the same viewport.
In an isolated preview, an empty vault showed its onboarding state. A vault
with a mod, set and relic returned the corresponding search and detail links.

## How to judge the release

The connected analytics provider required reconnection. No current organic traffic,
CTR or return-rate baseline was available in the audit. The observations above are
functional checks. Sitemap inclusion alone cannot establish indexing or traffic.

1. In Search Console compare complete 7-day and 28-day windows with the preceding
   equal windows, after allowing for reporting lag. Segment by landing page family,
   language and device. Track impressions, clicks, CTR and average position for
   mission, foundry, relic and set URLs. Inspect a sample of indexed canonicals.
2. In GA4 compare distinct organic visitors who save at least one item with all
   organic visitors reaching a market, set or relic page. Report first saves and
   alert creation separately. Check that external market opens per visitor remain
   stable. See [analytics definitions](analytics.md#market-discovery-and-repeat-visits).
3. For visitors with a first observed save on day 0, calculate the share with a
   second session on days 1–7 and on days 1–28. Use only cohorts with the full
   follow-up period. Within each cohort, count returning visitors who use the
   watchlist filter or reopen their portfolio. Compare with equivalent cohorts
   before release and report denominators. Account for update launches, language
   mix, attribution gaps and changes in event coverage.
4. Review zero-result submissions, guide clicks without a subsequent destination
   view and high-impression pages with falling CTR. Use those observations to
   choose the next content and usability changes.

## Remaining gaps

The mission interface has English fallback copy in multiple locales. Missing
mission metadata still needs source-level investigation. Foundry now uses the same current ask as the market table.
The two feeds can refresh at different times. Four of the 285 relevant asks
differed in the comparison. A populated vault or watchlist still needs a
catalogue-wide request for historical metrics.

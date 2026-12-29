# AI chat, public API, MCP, alert channels and feedback

Date: 2026-12-29. Asked by the owner. Decisions marked **(owner)** were chosen by the owner from a list.

## Why

The site computes things nobody else publishes (relic EV, set arbitrage, riven stats, drops joined with prices, written
guides), but only its own pages can read them. Four goals: ask in your own words, read the data from code or an AI
client, be told when a price moves, and tell us what is wrong. An account is the way in, so all of them show value first
and ask for the sign-in second.

Not goals: relaying warframe.market orders or player names, charging for anything, a model paid by the site.

## Decisions

- **Chat (owner):** 3 questions without an account, then sign-in. The visitor connects their own model: Puter, or an
  OpenAI / Anthropic / Gemini / OpenRouter key that stays in the browser. The site never pays for a model.
- **Email (owner):** Cloudflare Email Sending, from `warframe@digitalshopuy.com`. 3,000 a month are included and shared
  between the owner's sites, so the code stops at 80 a UTC day for the whole site and 5 a day per account.
- **Integrations (owner):** signed webhook, Discord, Telegram, private RSS, next to the existing browser push. Telegram
  stays off until `TELEGRAM_BOT_TOKEN` exists.
- **Address (owner):** ships on `warframe-app` / `warframe.digitalshopuy.com`. Addresses come from one module
  (`services/publicOrigin.ts`, `useSiteOrigin()` and `useApiBase()` in the app), so a move is a change of environment.

## Approaches considered

1. **Everything in the Express API (chosen).** Mongo, account tokens, cache and alert loop already live there.
2. MCP and account routes in Nitro, as in the reference app. It would need a second database connection and token check.
3. A separate service. One more process on a shared box for no gain.

## Access levels

| Caller | What | Limit |
|---|---|---|
| Nobody | `/v1`, `/v1/openapi.json`, `/v1/status`, `/v1/search`, `/v1/items/{slug}`, `/v1/highlights` | 20 a minute, 300 a day per IP |
| Nobody, through MCP | every read tool, as a taste | 40 tool calls a day per IP, then a text that asks for a key |
| API key or signed-in session | every read | 60 a minute, 5,000 a day per account |
| API key with `alerts:write` | create and delete price alerts | same |

- Keys look like `wfma_` + 40 characters. Only the SHA-256 is stored. Five per account. Shown once.
- Sent as `Authorization: Bearer`, `X-API-Key`, or `?key=` on `/mcp` only, for clients that cannot send a header. A key in
  the address can never write.
- A signed-in browser session reads but does not write through MCP: text from a tool must not be able to change an account.
- Limits are per account, never per key. The per-IP limiter of the site does not apply to `/v1` and `/mcp`: hosted AI
  clients share addresses. The client IP is `CF-Connecting-IP`, because `X-Forwarded-For` can be forged.
- Every answer is `private, no-store`: the edge worker stores by address only.

## One registry

`services/publicApi/registry.ts` holds each read once: name, REST path, arguments, access, description, `run`. From it come
the REST routes, the OpenAPI document and the MCP tools. A test fails when one of them lacks an entry.
Reads go through the same cached routes the site uses (loopback), never straight to a full collection.
Player names, player ids and single orders are removed: only aggregates leave.

Every record has `pageUrl`. Errors: `{ "error": { "code", "message" } }` with a real status.

## Alerts

The watchlist of the account is still the only list of alerts. One pass (90 s, the price map the push loop already reads)
compares it with prices **only for accounts with a channel on**. A crossing becomes one row in `warframe-alert-events`
(unique `dedupeKey`, removed after 30 days). That row is the RSS feed, the history in `/account` and the retry queue.

| Channel | Set-up | Failure |
|---|---|---|
| Email | the verified address of the sign-in; several alerts of a pass = one mail; unsubscribe link and header | 3 tries |
| Webhook | https only, public addresses only, signed `X-WFMA-Signature: t=<unix>,v1=<hmac sha256 of "t.body">` | 6 tries, off after 15 failures in 24 h |
| Discord | webhook address of a channel | same |
| Telegram | one-tap link; `/stop` disconnects | same |
| RSS | secret address, can be renewed | none |

`POST /me/sync` receives the `updatedAt` the browser last saw. Alerts created later through the API are kept.

## Chat

Skill `site-assistant`, files copied from `gastos-gub`. Bubble on every page and `/assistant`. History in the browser;
in the account when signed in and the visitor chose it (`/me/chats`).

### HTTP contract for the client

- `POST {api}/mcp`, JSON-RPC, no session. `Authorization: Bearer <firebase id token>` when signed in. Tool `_meta.core` marks the short list.
  `instructions` come in `initialize`. A tool answer is JSON text in `content[0].text`; records carry `pageUrl`, `name`, `slug`.
- `GET {api}/me/chats` → `RemoteSummary[]`; `DELETE` clears all.
- `GET|PUT|DELETE {api}/me/chats/{id}`; `GET|PUT {api}/me/chats/images/{id}` (body `{ data }`). Header `x-chat-owner: <uid>`, 409 when it differs.
  Same bodies and answers as `gastos-gub/app/server/api/account/chats`.

## Account routes

- `GET /me/keys`, `POST /me/keys {name, scopes}` → `{ key, record }`, `DELETE /me/keys/{id}`
- `GET /me/channels`, `PUT /me/channels/{email|webhook|discord|rss} {…}`, `DELETE /me/channels/{name}`, `POST /me/channels/{name}/test`,
  `POST /me/channels/telegram/link` → `{ url }`, `GET /me/alerts/events`
- `/me/delete` also removes keys, channels, events, chats and images.

## Feedback

`POST /feedback`, open to visitors, stored first and mailed after. Form from footer, drawer and error page, `#suggestion`
and `#bug` open it.

## Distribution

`/developers` page, `llms.txt`, skill in `skills/warframe-market/` (Python, no dependencies), Claude Code marketplace in
`.claude-plugin/`, Markdown-only connector plugin in `plugins/warframe-market/`, zip on the `skill` release.

## Done when

Unit tests for each rule above; MCP probe green against real data; six questions answered by a real model; pages checked
at 1280 and 375; deployed by CI and looked at live.

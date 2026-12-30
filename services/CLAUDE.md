# services/ — backend business logic

Domain logic + external clients the API endpoints call. `server.ts` builds a `Warframe`
facade (`warframe.ts` / `WarframeFacade.ts`) that composes these. `services/index.ts` is the
barrel export.

## Layout

- **HTTP clients** — `HttpService` (axios), `UndiciHttpService` (undici). Both implement
  `IHttpClient`; services get one by DI so the same logic runs on either backend.
- **`BaseWarframeClient`** — abstract Template-Method base; subclasses pick the HTTP client.
  Shared fetch/proxy/anti-detection lives here. Extend it, don't fork it.
- **Domain services** — `Market`, `Riven`, `Relic`, `Item`, `Set`, `Drop`, `Mission`,
  `Foundry`, `MarketAnalytics`, `PriceHistory`, `Translation`. One responsibility each.
- **Pure calculators** (no I/O, easiest to test) — `OrderCalculator`, `StatisticsCalculator`,
  `ItemProcessor`, `ModFlipCalculator`, `EndoCost`.
- **Caching** — `CacheService` (Redis L1+L2, stale-serve, bg refresh), `CacheWarmer`
  (keeps heavy aggregates warm so a cold recompute never reaches Cloudflare → 502).
- **Auth/push** — `firebaseToken`, `UserDataService`, `userMerge/userValidate/userTypes`,
  `PushAlertService`, `PushSubscriptionService`, `push{Eval,Messages,Validate}`.
- **Proxy/transport** — `ProxyManagerAdapter`, `SocksConnector`, `HeaderService`.
- **`publicApi/`** — what other programs read: `/v1`, `/v1/openapi.json` and the MCP server at `/mcp`. `registry.ts` is the
  one list of reads; REST, MCP, the document, the AI chat and the Claude skill all come from it. Add a read there and
  nowhere else. Try it over live data with `npx ts-node --transpile-only scripts/dev/public-api-serve.ts`.
- **`account/`** — what hangs from a signed-in account: API keys, alerts changed by a program, saved chats, and the routes.
- **`alerts/`** — alert channels (email, Discord, Telegram, webhook, RSS): detect, store the event, deliver with retries.
- **`collection.ts`** — driver access with atomic updates for the three above; `mailer.ts`, `dailyCounter.ts`,
  `net/publicHost.ts` (the only way to call an address that a user wrote), `siteFeedback.ts`.
- **`baro/`** — Baro Ki'Teer: `history.json` (visits up to Dec 2026, made by `scripts/build-baro-history.mjs`), the visits recorded
  since, prices, advice and videos. It hangs from reads of `/baro`. Try it over live data, also as if he were here, with
  `npx ts-node --transpile-only scripts/dev/baro-serve.ts 3598 here`.
- **`live/`** — real-time feed engine (own process, `live.ts`).

## Conventions

- Every service `Foo.ts` has a sibling `Foo.test.ts` (jest, `*.test.ts`). Add/keep tests —
  `npm run test:unit` is a **blocking** CI gate.
- Imports are **relative** (`../constants`, `../database`). The `@services/*` aliases exist
  only in jest's `moduleNameMapper`, not in app code.
- Code shared with the site is imported from `../app/app/utils/*`: only files without Vue, `~` or `import.meta`.
- What needs a database is in `*.integration.test.ts`, which CI does not run. Its first lines say how to run it.
- Pure calculators take data in / return data out — test those directly, no mocks.
- Keep a service to one concern; if it grows two, split it (mirrors how it's already sliced).

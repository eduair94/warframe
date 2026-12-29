<div align="center">

# ◈ Warframe Market Analytics

**Scan the whole [Warframe.market](https://warframe.market) at once — spot underpriced prime parts, value your relics and rivens, and catch flips in real time.**

[![Live · warframe-app.digitalshopuy.com](https://img.shields.io/badge/▶_LIVE_APP-warframe--app.digitalshopuy.com-c8a85c?style=for-the-badge&labelColor=0d0e17)](https://warframe-app.digitalshopuy.com)

[![Nuxt 4](https://img.shields.io/badge/Nuxt-4-35d6d0?style=flat-square&logo=nuxtdotjs&logoColor=white&labelColor=0d0e17)](https://nuxt.com)
[![Vuetify 3](https://img.shields.io/badge/Vuetify-3-35d6d0?style=flat-square&logo=vuetify&logoColor=white&labelColor=0d0e17)](https://vuetifyjs.com)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-35d6d0?style=flat-square&logo=typescript&logoColor=white&labelColor=0d0e17)](https://www.typescriptlang.org)
[![Node ≥ 20](https://img.shields.io/badge/Node-%E2%89%A520-35d6d0?style=flat-square&logo=nodedotjs&logoColor=white&labelColor=0d0e17)](https://nodejs.org)
[![License ISC](https://img.shields.io/badge/License-ISC-c8a85c?style=flat-square&labelColor=0d0e17)](LICENSE)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-c8a85c?style=flat-square&labelColor=0d0e17)](CONTRIBUTING.md)

[![Warframe Market Analytics — scan the whole market at once](app/public/img/screenshot-wide.png)](https://warframe-app.digitalshopuy.com)

*Free · No signup · Installable PWA · Open source · Not affiliated with Digital Extremes or Warframe.market*

</div>

---

## ◈ What this is (in plain terms)

Warframe.market is great for looking up **one** item at a time. This project flips that around: it continuously reads the **public** Warframe.market API, stores a daily price history, and turns it into screeners and tools that answer questions the official site can't at a glance —

> *Which prime sets are cheaper bought as parts? Which relics are worth cracking right now? What's my riven actually worth? What's a good flip this minute?*

It's an **independent, open-source fan project.** Everything it shows is derived from public market data. Every tool works without an account; signing in (free) adds sync between devices, alert channels and an API key. The code is right here for you to read, run, or self-host. See [**Transparency & Trust**](#-transparency--trust) for exactly how it sources data and handles privacy.

**Live app → [warframe-app.digitalshopuy.com](https://warframe-app.digitalshopuy.com)**

---

## ◈ The tools

| Tool | What it answers |
|------|-----------------|
| [**Market Screener**](https://warframe-app.digitalshopuy.com) | Every tradeable item in one sortable table — spread, discount vs. average, 48h volume, ducat value |
| [**Live Signals**](https://warframe-app.digitalshopuy.com/live) | Real-time order feed with buy / sell / flip verdicts as they hit the market |
| [**Set vs. Parts**](https://warframe-app.digitalshopuy.com/comparison) | Is a prime set cheaper assembled, or bought part-by-part? |
| [**Relic Value**](https://warframe-app.digitalshopuy.com/relics-value) | Expected platinum payout per relic (Intact / Radiant) |
| [**Ducat Efficiency**](https://warframe-app.digitalshopuy.com/ducats) | Best ducats-per-platinum parts for Baro Ki'Teer |
| [**Flip Finder**](https://warframe-app.digitalshopuy.com/flip) | The widest, most liquid buy/sell spreads |
| [**Riven Value**](https://warframe-app.digitalshopuy.com/riven-value) | Estimate a riven mod's platinum worth |
| [**Endo Farming**](https://warframe-app.digitalshopuy.com/endo) | Cheapest Endo-per-platinum riven listings |
| [**Vaulted**](https://warframe-app.digitalshopuy.com/vaulted) · [**Vault Spikes**](https://warframe-app.digitalshopuy.com/vault-spikes) | Track vaulted prime prices climbing in value |
| [**Portfolio**](https://warframe-app.digitalshopuy.com/portfolio) | Track items you hold + optional in-browser price alerts |

## ◈ A look inside

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="https://warframe-app.digitalshopuy.com/live"><img src="app/public/img/screenshots/live.png" alt="Live Signals — real-time order feed with buy/sell/flip verdicts"></a>
      <p align="center"><strong>Live Signals</strong> — real-time buy / sell / flip verdicts</p>
    </td>
    <td width="50%" valign="top">
      <a href="https://warframe-app.digitalshopuy.com/comparison"><img src="app/public/img/screenshots/comparison.png" alt="Set vs Parts — cheaper as a set or by parts?"></a>
      <p align="center"><strong>Set vs. Parts</strong> — cheaper assembled, or part-by-part?</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="https://warframe-app.digitalshopuy.com/relics-value"><img src="app/public/img/screenshots/relics-value.png" alt="Relic Value — crack it or cash it?"></a>
      <p align="center"><strong>Relic Value</strong> — crack it, or sell it?</p>
    </td>
    <td width="50%" valign="top">
      <a href="https://warframe-app.digitalshopuy.com/ducats"><img src="app/public/img/screenshots/ducats.png" alt="Ducat Efficiency — most ducats per platinum"></a>
      <p align="center"><strong>Ducat Efficiency</strong> — most ducats per platinum for Baro</p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="https://warframe-app.digitalshopuy.com/flip"><img src="app/public/img/screenshots/flip.png" alt="Flip Finder — realistic margins that actually clear"></a>
      <p align="center"><strong>Flip Finder</strong> — realistic margins that actually clear</p>
    </td>
    <td width="50%" valign="top">
      <a href="https://warframe-app.digitalshopuy.com/vaulted"><img src="app/public/img/screenshots/vaulted.png" alt="Vaulted — every vaulted item ranked by value"></a>
      <p align="center"><strong>Vaulted</strong> — vaulted primes ranked by what they're worth</p>
    </td>
  </tr>
</table>

<div align="center">
  <img src="app/public/img/screenshot-narrow.png" alt="Warframe Market Analytics on mobile" width="300">
  <br>
  <em>Runs anywhere — it's an installable PWA, so it works like a native app on your phone.</em>
</div>

---

## ◈ Table of contents

- [What this is](#-what-this-is-in-plain-terms)
- [The tools](#-the-tools)
- [A look inside](#-a-look-inside)
- [Transparency & Trust](#-transparency--trust)
- [Features](#-features)
- [Tech stack](#-tech-stack)
- [Architecture](#-architecture)
- [Quick start](#-quick-start)
- [Full installation](#-full-installation)
- [Configuration](#-configuration)
- [Data synchronization](#-data-synchronization)
- [API reference](#-api-reference)
- [Deployment](#-deployment)
- [Troubleshooting](#-troubleshooting)
- [Contributing](#-contributing)
- [Support the project](#-support-the-project)
- [License & attribution](#-license--attribution)

---

## ◈ Transparency & Trust

Because this tool is built for the community, here's the full, honest picture of how it works. Nothing below is hidden in the code.

### Where the data comes from
- **100% from the public [Warframe.market API](https://warframe.market/api_docs)** and the community drop tables. No private endpoints, no logged-in scraping of other players, no in-game data extraction.
- Prices are **synced on a schedule** and cached, then served from our own database. The app builds a **daily price-history series** over time so it can show trends and discounts — a fresh deploy starts with an empty history and fills in as syncs run.
- Every number is an **estimate from public order books.** Markets move constantly — always confirm the live listing on Warframe.market before you trade.

### Your privacy
The full text is on the site: [**Privacy**](https://warframe-app.digitalshopuy.com/privacy). In short:
- **No account needed.** Your portfolio, alerts and settings live in your own browser (`localStorage`).
- **If you sign in**, those lists are copied to our database so that your devices share them. You can export or delete everything from the account page.
- **Alert channels** (email, Discord, Telegram, webhook, RSS, browser push) send only what you turn on.
- **The AI chat** talks from your browser to the model you connect. We do not pay for it, and we never see your key.
- The site measures its use with Google Analytics, Microsoft Clarity and Sentry; the privacy page says how to avoid it.

### How we use the Warframe.market API
We follow [Warframe.market's rules for third-party tools](https://docs.warframe.market/docs/rules/overview/):
- **We identify ourselves.** Every request to Warframe.market, REST and WebSocket, sends one dedicated User-Agent: `WarframeMarketAnalytics/<version> (+https://warframe-app.digitalshopuy.com; https://github.com/eduair94/warframe)` ([`services/WfmIdentity.ts`](services/WfmIdentity.ts)). We do not imitate a browser, forge `Origin`/`Referer`, rotate proxies, or vary TLS fingerprints toward Warframe.market. Older versions of this project did, and every server that sent that traffic was blocked.
- **Incremental, not a mirror.** The price sync reads the `/v2/orders/recent` feed once a minute and only refreshes items that changed or are due: liquid items every ~2 h, quiet ones every 6–24 h ([`services/PriceRefreshScheduler.ts`](services/PriceRefreshScheduler.ts)). Results are cached, so one upstream call serves every visitor.
- **Well under the limit.** All processes together stay around 1 request/second, far below the documented 3 req/s ([`services/WfmRateLimiter.ts`](services/WfmRateLimiter.ts)). A 429 slows the client down, and a Cloudflare challenge pauses it for 15 minutes. Neither is retried around.
- It reads only **public** data that any visitor can see, never logs into accounts, and never touches the game client. The proxy-rotation code in `anti-detection.ts` is legacy, applies only to other hosts, and is off in production (`PROXY_LESS=true`).

### Not affiliated
- This is a **community fan project.** It is **not** affiliated with, endorsed by, or operated by **Digital Extremes** (Warframe) or **Warframe.market**. All game content and trademarks belong to Digital Extremes.

### It's yours to inspect
- **Fully open source (ISC).** Read every line, [self-host it](#-full-installation), fork it, or [open an issue](https://github.com/eduair94/warframe/issues). No secrets are required to run it — this repo ships **only** example templates and placeholders (see [`.env.example`](.env.example)).

---

## ◈ Features

- **Whole-market screener** — every tradeable item in one sortable, filterable table (spread, discount, 48h volume, ducats).
- **Real-time Live Signals** — Socket.IO order feed with buy / sell / flip verdicts and thin-market safety flags.
- **Relic, ducat & riven analytics** — expected relic payouts, ducat efficiency for Baro, and riven value/Endo estimates.
- **Daily price history & trend indicators** — one price point per item per day, charted on the item detail view.
- **Vault tracking** — surface vaulted primes whose prices are spiking.
- **Copy WTS/WTB** — generates the standard trade-chat shorthand to paste into the game manually.
- **In-browser portfolio & alerts** — track holdings and set sell-price thresholds, stored locally.
- **Full internationalization** — multi-language UI (EN/ES and more).
- **Installable PWA** — add to home screen; works offline-friendly and mobile-first.
- **Layered caching (Redis + edge)** so cold paths never stall the API.

---

## ◈ Tech stack

| Layer | Technology |
|-------|-----------|
| Frontend | **Nuxt 4**, **Vuetify 3**, TypeScript, PWA |
| Backend API | **Node.js**, **Express**, TypeScript |
| Real-time | **Socket.IO** live feed |
| Database | **MongoDB** (Mongoose) |
| Caching | **Redis** L2 + in-process L1 + Cloudflare edge |
| Data source | Public **Warframe.market API** + community drop tables |
| Process mgmt | **PM2** / Docker Compose |

---

## ◈ Architecture

```
warframe/
├── app/                # Nuxt 4 + Vuetify 3 frontend (PWA)
│   ├── app/            # pages, components, composables
│   ├── i18n/           # translations
│   └── public/img/     # logo + screenshots
├── Express/            # Express server wrapper (routing, caching, rate limits)
├── services/           # data/analytics services
├── constants/          # shared constants
├── proxies/            # (optional, git-ignored) proxy lists
├── server.ts           # API entry point — registers all routes
├── live.ts             # real-time Socket.IO feed process
├── warframe.ts         # Warframe.market API client
├── anti-detection.ts   # optional proxy rotation / throttling
├── database.ts         # MongoDB connection + models
└── sync_*.ts           # scheduled data-sync scripts
```

**Data flow:** `sync_*.ts` reads the public Warframe.market API → normalizes and stores it in MongoDB (building a daily price history) → `server.ts` serves cached JSON through Redis + Cloudflare → the Nuxt app renders the tools.

---

## ◈ Quick start

Prefer not to run anything? **Just use the [live app](https://warframe-app.digitalshopuy.com).** To run it yourself:

```bash
# 1. Clone
git clone https://github.com/eduair94/warframe
cd warframe

# 2. Install backend + frontend deps
npm run setup            # = npm install && cd app && npm install

# 3. Configure (only MONGODB_URI is strictly required)
cp .env.example .env     # edit MONGODB_URI; set PROXY_LESS=true to skip proxies

# 4. Seed the database (items first, then prices)
npm run sync_items
npm run sync_prices

# 5. Run — API + frontend in two terminals
npm run dev              # API  → http://localhost:3529
cd app && npm run dev    # web  → http://localhost:3312
```

> **Minimum to boot:** Node ≥ 20, a reachable MongoDB, and `PROXY_LESS=true`. Everything else (Redis, proxies, reCAPTCHA, the live feed) is optional and degrades gracefully.

---

## ◈ Full installation

### Prerequisites

| Requirement | Version | Notes |
|-------------|---------|-------|
| **Node.js** | ≥ 20 | [Download](https://nodejs.org/) — see `.nvmrc` |
| **MongoDB** | ≥ 4.4 | Local or [Atlas](https://www.mongodb.com/cloud/atlas) (free tier works) |
| **Redis** | optional | Enables the durable L2 cache; without it, in-process cache is used |
| **PM2** | optional | For production process management |

### 1 — Clone & install

```bash
git clone https://github.com/eduair94/warframe
cd warframe
npm install          # backend
cd app && npm install && cd ..   # frontend
```

### 2 — Configure the backend

```bash
cp .env.example .env
```

At minimum, set your MongoDB connection and (if you don't have proxies) disable them:

```env
MONGODB_URI=mongodb://localhost:27017/warframe
PROXY_LESS=true
API_PORT=3529
```

> 🔒 **Your `.env` holds your real config and must never be committed.** It's already in `.gitignore`. This repo intentionally contains **no** keys, proxies, or credentials — only `.env.example`.

### 3 — Configure the frontend

The Nuxt app in `app/` reads its own env for the API URL:

```env
# app/.env
API_URL=http://localhost:3529
BASE_URL=http://localhost:3312
```

### 4 — Set up MongoDB

**Local:**
```bash
# Windows:  net start MongoDB
# macOS:    brew services start mongodb-community
# Linux:    sudo systemctl start mongod
```

**Cloud:** create a free [Atlas](https://www.mongodb.com/cloud/atlas) cluster and paste its connection string into `MONGODB_URI`.

### 5 — Seed & run

```bash
npm run sync_items && npm run sync_prices   # seed
npm run dev                                 # API
cd app && npm run dev                       # frontend
```

---

## ◈ Configuration

Core environment variables (see [`.env.example`](.env.example) for the complete, commented list including Redis cache, cache warmer, and the live-feed process):

| Variable | Description | Default | Required |
|----------|-------------|---------|----------|
| `MONGODB_URI` | MongoDB connection string | `mongodb://localhost:27017/warframe` | ✅ |
| `API_PORT` | Backend API port | `3529` | — |
| `FRONTEND_PORT` | Frontend port | `3312` | — |
| `PROXY_LESS` | Disable proxy usage entirely | `false` | — |
| `PROXY_API_KEY` | ProxyScrape API key (only if using proxies) | — | — |
| `PROXY_TYPE` | Proxy type (`http` / `socks5`) | `http` | — |
| `REDIS_URL` | Redis L2 cache (optional; falls back to in-process) | — | — |
| `CACHE_TTL_SECONDS` | Fresh TTL for cached GET routes | `60` | — |
| `RECAPTCHA_SITE_KEY` / `RECAPTCHA_SECRET_KEY` | reCAPTCHA for protected POSTs (optional) | — | — |
| `ADMIN_SYNC_TOKEN` | Guards sync-triggering endpoints | — | — |
| `LIVE_FEED_MODE` | Live feed: `poller` / `socket` / `off` | `poller` | — |

---

## ◈ Data synchronization

The `sync_*` scripts pull public data into MongoDB. Run `sync_items` **first** (everything else references it):

```bash
npm run sync_items      # all Warframe items (run first)
npm run sync_prices     # current market prices → builds daily history
npm run sync_rivens     # riven mod auctions
npm run sync_auctions   # auction data
npm run sync_drops      # relic drop tables
```

**In production**, PM2 (`ecosystem.config.js`) schedules these — items daily, prices/auctions on a rolling basis. Price history and trend indicators only become meaningful after `sync_prices` has run for several days, since the series is built one day at a time from public data.

---

## ◈ API reference

### Public API, MCP server and Claude skill

The supported way to read our analytics from outside. Everything is described on the
[**developers page**](https://warframe-app.digitalshopuy.com/developers); a key is free with an account, and a few reads work without one.

| What | Where |
|------|-------|
| REST | `https://warframe.digitalshopuy.com/v1`, described by [`/v1/openapi.json`](https://warframe.digitalshopuy.com/v1/openapi.json) |
| MCP server | `https://warframe.digitalshopuy.com/mcp` (Streamable HTTP) |
| Claude Code plugin | `/plugin install warframe-market --marketplace eduair94/warframe` |
| Agent Skill | [`skills/warframe-market`](skills/warframe-market): `npx skills add eduair94/warframe`, or the [zip](https://github.com/eduair94/warframe/releases/download/skill/warframe-market-skill.zip) |

### Internal endpoints

These serve the site's own pages and change with them. Responses are cached via Redis + edge.

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/` | All items with market data (screener payload) |
| `GET` | `/set/:url_name` | A specific item/set |
| `GET` | `/sets_comparison` | Set-vs-parts comparison data |
| `GET` | `/relics` | All relics |
| `GET` | `/relics_ev` | Relic expected-value payouts |
| `GET` | `/relic/:url_name` | A specific relic |
| `GET` | `/drops/map` · `/drops/item/:name` | Drop-table data |
| `GET` | `/rivens` · `/riven_weapons` · `/riven_value/:weapon` | Riven data & valuation |
| `GET` | `/endo_flip` | Endo-efficiency riven listings |
| `GET` | `/orders/:url_name` | Order book for an item |
| `GET` | `/price_history/:url_name` | Daily price history for an item |
| `GET` | `/market_analytics` | Aggregate market analytics |

> `build_relics` / `build_drops` trigger live DB writes and are rate-limited + guarded by `ADMIN_SYNC_TOKEN` when set.

---

## ◈ Deployment

### Docker Compose

Builds the backend, frontend, and a MongoDB container together. **`.env` must exist in the repo root first** — Compose reads it for port substitution and to pass config into the API container:

```bash
cp .env.example .env      # edit with real settings
npm run docker:run        # docker-compose up -d
npm run docker:stop       # docker-compose down
```

In Compose, the API connects to the `mongodb` service directly (`MONGODB_URI` is overridden to `mongodb://mongodb:27017/warframe`).

### PM2

```bash
npm run build && (cd app && npm run build)
pm2 start ecosystem.config.js
pm2 status && pm2 logs
```

---

## ◈ Troubleshooting

<details>
<summary><strong>Database connection errors</strong></summary>

Confirm MongoDB is running (`sudo systemctl status mongod` / `net start MongoDB`) and that `MONGODB_URI` is reachable from where the API runs.
</details>

<details>
<summary><strong>Port already in use</strong></summary>

```bash
npx kill-port 3529        # or change API_PORT / FRONTEND_PORT in .env
```
</details>

<details>
<summary><strong>403 / rate-limit errors during sync</strong></summary>

Warframe.market's Cloudflare is throttling or challenging your IP. Lower `WFM_MAX_RPS` and wait: the client already backs off on 429s and pauses 15 minutes on a challenge. Do **not** add rotating proxies or browser-like headers. Warframe.market's rules say clients that hide their identity may be blocked, and that is how this project's own servers got blocked in 2026. If you run your own copy, set `WFM_USER_AGENT` to identify it.
</details>

<details>
<summary><strong>Memory issues on large syncs</strong></summary>

```bash
export NODE_OPTIONS="--max-old-space-size=4096"
```
</details>

<details>
<summary><strong>Enable debug logging</strong></summary>

Set `DEBUG=warframe:*` (or `DEBUG=true`) in `.env`.
</details>

---

## ◈ Contributing

Contributions are genuinely welcome — bug reports, translations, new tools, or fixes. See [**CONTRIBUTING.md**](CONTRIBUTING.md) for the full guide.

```bash
git checkout -b feature/my-improvement
# make changes; keep TypeScript + ESLint/Prettier happy
npm run lint && npm test
git commit -am "feat: describe your change"
git push origin feature/my-improvement   # then open a PR
```

Please also review [`SECURITY.md`](SECURITY.md) before submitting — and never commit real credentials, proxy lists, or `.env` files.

---

## ◈ Support the project

This is a free, no-ads, community project maintained on personal time. If it saves you platinum, a coffee is hugely appreciated (entirely optional — the tool stays 100% free either way):

[![Ko-fi](https://img.shields.io/badge/Ko--fi-Support-c8a85c?style=for-the-badge&logo=ko-fi&logoColor=white&labelColor=0d0e17)](https://ko-fi.com/cambio_uruguay)

The best free way to help: ⭐ **star the repo**, report bugs, and share it with your clan.

---

## ◈ License & attribution

- **License:** [ISC](LICENSE) — free to use, modify, and self-host.
- **Data:** public [Warframe.market API](https://warframe.market/api_docs) & community drop tables.
- **Built with:** [Nuxt](https://nuxt.com) · [Vuetify](https://vuetifyjs.com) · [Express](https://expressjs.com) · [MongoDB](https://www.mongodb.com) · [Socket.IO](https://socket.io).

> **Disclaimer:** Warframe Market Analytics is an independent, community-made fan project. It is **not affiliated with, endorsed by, or operated by Digital Extremes or Warframe.market.** *Warframe* and all related content are trademarks of Digital Extremes Ltd. All market figures are estimates from public data — always verify live listings before trading.

<div align="center">

**◈ Made by the community, for the Tenno. ◈**

[Live app](https://warframe-app.digitalshopuy.com) · [Report a bug](https://github.com/eduair94/warframe/issues) · [Contribute](CONTRIBUTING.md)

</div>

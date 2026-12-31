# Runbook — production is down

The public stack is two hostnames on one box, reached through a Cloudflare
Tunnel. Anything that kills the box, the tunnel, or pm2 takes both hostnames
down at once.

```
visitor ──► Cloudflare edge ──► [Worker: edge cache + outage shield]
                                      │
                                      ▼
                          Cloudflare Tunnel (cloudflared)
                                      │
                          prod VPS 167.148.41.11 (InterServer)
                            ├─ pm2 warframe-server   :3529   API
                            ├─ pm2 warframe-app      :3312   Nuxt SSR
                            ├─ pm2 warframe-sync-*           importers
                            └─ mongod                :27017
```

Redis lives on **separate** boxes (`104.234.204.107`, `147.93.146.232`), so a
prod-box outage does not take the cache layer with it.

---

## 1. Identify which layer is broken

Run this from anywhere:

```bash
curl -sI https://warframe.digitalshopuy.com/health | head -3
curl -s   https://warframe.digitalshopuy.com/health
ssh warframe167 'pm2 status; systemctl is-active cloudflared mongod'
```

| Symptom | Layer | Go to |
| --- | --- | --- |
| `530` + body says **Cloudflare Tunnel error / 1033** | tunnel or box | §2 |
| `521` / `522` / `523` | box up, service or firewall down | §3 |
| `503` + `x-edge-cache: OFFLINE` | origin down, shield answering | §2 |
| `200` + `x-edge-cache: STALE-ON-ERROR` | origin down, visitors served stale | §2 |
| `200` + `{"ok":false,"mongo":"down"}` | API up, mongo down | §3 |
| `200` + `{"ok":true}` but a page is broken | app bug, not infra | normal debugging |
| Site up, but prices "updated N days ago" | warframe.market refusing us | §4 |

**`x-edge-cache` is also how you tell whether the Worker is deployed at all.**
If the header is missing entirely, the Worker is not routed at that hostname —
the new Worker tags every response it handles.

## 2. The box or the tunnel is gone

```bash
ping -c3 167.148.41.11
ssh warframe167 'uptime'
```

**SSH times out and ping fails → the VM itself is not running.** Nothing on the
box can be fixed remotely, and no amount of config would have prevented it.
Check the host:

1. **Provider status page first: <https://status.vshield.com/>.** The VDS runs on
   vShield's network. A "Network outage — VDS USA" incident listing NY/LA nodes
   as *Host unreachable* means the VM is fine and only its network is gone —
   there is nothing to fix on our side (2026-09-29 incident below).
2. **InterServer control panel** (<https://my.interserver.net>) → VPS → is it
   *powered off*, is the node under *maintenance*, is the account *suspended*?
   Caveat: **"Running" only means the hypervisor process is up**, and during a
   node network outage the panel's *Restart* never reaches the guest (the VM
   kept 38 days of uptime through a "restart" on 2026-09-29).
3. Powered off → power it on. Node under maintenance → **open a ticket and ask
   to be migrated to a healthy node** rather than waiting out the repair.
4. Sanity check from inside the datacentre: `.10` (`ssh build`, port 2223) has
   sat on a different node in both incidents. From there, an ARP probe tells a
   dead guest/network from a firewall:
   ```bash
   ssh build 'ip neigh flush 167.148.41.11; ping -c2 -W2 167.148.41.11; ip neigh show 167.148.41.11'
   ```
   `FAILED` / `INCOMPLETE` = nothing answering at layer 2 (VM off, hung, or its
   node's network down). `REACHABLE` with ports closed = guest up, services or
   firewall down → §3.
5. Both `167.148.41.10` and `.11` dark at once usually means one host node or an
   account-level suspension — mention both IPs in the ticket.

**SSH works → the tunnel is the problem:**

```bash
ssh warframe167 'systemctl status cloudflared --no-pager | head -20'
ssh warframe167 'systemctl restart cloudflared && sleep 5 && systemctl is-active cloudflared'
```

Once the box is back, re-arm boot persistence and verify:

```bash
ssh warframe167 'cd /path/to/repo && bash scripts/prod-bootstrap.sh'
```

## 3. Box is up, service is down

```bash
ssh warframe167 'pm2 status'
ssh warframe167 'pm2 logs warframe-server --lines 60 --nostream'
ssh warframe167 'curl -s localhost:3529/health'
ssh warframe167 'pm2 restart warframe-server warframe-app'
```

If `pm2 status` is **empty** after a reboot, pm2 came up without its saved
process list. **Do not run `pm2 save` in that state** — it overwrites
`/root/.pm2/dump.pm2` with the empty list and destroys the saved definitions for
every app on the box. Recover with:

```bash
cp /root/.pm2/dump.pm2 /root/.pm2/dump.pm2.bak-$(date +%F-%H%M)   # first
pm2 resurrect                                                     # then
```

Then find out why it did not resurrect itself:

```bash
journalctl -u pm2-root -b --no-pager | tail -30
ls -la /etc/systemd/system/multi-user.target.wants/ | grep pm2   # more than one?
```

Two pm2 units enabled at boot is a fight over the same `PM2_HOME`, not
redundancy. `scripts/prod-bootstrap.sh` detects and unlinks the loser.

Mongo down: `systemctl status mongod`, check disk with `df -h` (a full disk stops
mongod and is a common silent cause).

---

## 4. Site is up, prices are frozen

The site serves the last stored prices, so a dead upstream looks like "updated
N days ago", not an error.

```bash
ssh warframe167 'mongo --quiet warframe --eval "db.getCollection(\"warframe-items\").find().sort({priceUpdate:-1}).limit(1).forEach(d=>print(d.priceUpdate))"'
ssh warframe167 'pm2 logs warframe-sync-prices --lines 30 --nostream'
ssh warframe167 'curl -s -o /dev/null -w "%{http_code} cf=%header{cf-mitigated}
" -H "User-Agent: WarframeMarketAnalytics/2.0.0 (+https://warframe-app.digitalshopuy.com; https://github.com/eduair94/warframe)" https://api.warframe.market/v2/orders/item/ash_prime_set'
curl -s https://warframe.digitalshopuy.com/health   # prices_sync.state says why
```

`/health` → `prices_sync` (written by the sync about once a minute, see
`services/SyncStatus.ts`): `blocked` = Cloudflare challenge on the egress,
`stalled` = no heartbeat for 10 min (process dead or DB tunnel down),
`unknown` = never reported, `syncing`/`idle` = healthy.

- `403 cf=challenge` → Cloudflare is challenging this IP. warframe.market allows
  **3 requests/second per client** and its
  [rules](https://docs.warframe.market/docs/rules/overview/) say it blocks
  clients that impersonate browsers, hide their identity, act as data mirrors
  or waste requests. Every process paces itself (`services/WfmRateLimiter.ts`,
  budgets in `ecosystem.config.js`), identifies itself
  (`services/WfmIdentity.ts`) and pauses 15 min on a challenge. Look at the
  traffic before anything else: request rate, 429 count, headers. Do **not**
  re-enable proxy rotation, add browser headers or raise `CONCURRENCY`. A fixed
  egress is supported with `WFM_PROXY_URL`, with the same budgets and breaker
  (see below). The challenges seen so far never lifted on their own, even after
  weeks.
- `403` with body `Deprecated` → a retired v1 endpoint. Move that call to v2.
- Log line `⛔ warframe.market Cloudflare challenge … pausing all requests until …`
  = the breaker is open; fix the traffic source or the configured egress. A
  process that is online but repeatedly challenged is not a successful sync.

### The sync host (`.10`)

Since 2026-10-11 the syncs that call warframe.market (prices, auctions, items,
rivens, translations, repair-sets) run on `.10` (`ssh build`, root, port 2223)
from `/opt/warframe-sync`, under `ecosystem.sync.config.js` (pm2 names
`warframe-offbox-*`), at the same per-IP budget. They write to the prod
database through `warframe-offbox-tunnel`: autossh with the dedicated key
`/root/.ssh/warframe_db_tunnel`, authorized in debian10's `authorized_keys` on
`.11` as `restrict,port-forwarding,permitopen="127.0.0.1:27017",command="/bin/false"`
(no shell, Mongo only). The API host parks its copies with
`WFM_SYNC_ENABLED=false` in its `.env`; drops, foundry and live stay there.

```bash
ssh build 'pm2 ls | grep offbox; pm2 logs warframe-offbox-sync-prices --lines 20 --nostream'
# update after a deploy that touches sync code:
ssh build 'cd /opt/warframe-sync && git pull --ff-only && export PATH=$(dirname $(. ~/.nvm/nvm.sh && nvm which 24)):$PATH && npm ci && npm run build && pm2 startOrRestart ecosystem.sync.config.js --update-env && pm2 save'
```

CI does that update by itself once `SYNC_DEPLOY_ENABLED` is `true` (job "Deploy the sync host"): its key can only run
`scripts/sync-host/deploy-gate.sh`, installed there as `/usr/local/sbin/warframe-sync-deploy-gate`. It goes back to the
previous commit when the build fails or no price is saved in 4 minutes, does nothing when no code of the syncs changed,
and refuses (exit 4) while warframe.market is challenging us, because a restart forgets the pause (a commit that fixes
the reason of the block: run the workflow by hand with `sync_anyway`).

**How fast prices can be** (measured 2026-12-30): the sync uses 1.9 % of one core; it waits for its request budget, so
another language would change nothing. Each refresh spent two requests, orders and 48-hour statistics. The
statistics now come from `warframe-item-statistics` for 2 h (busy items), 4 h (the others) or 1 h (when the average
decides which orders are believed, `services/StatisticsStore.ts`), and the price budget is 1 request a second. Simulated with the real scheduler and catalogue: 17 -> 30 to 41 prices a minute,
median age of busy items 59 -> 22 min, of the others 235 -> 95 min. All callers together stay near half of the
documented 3 a second, from one address with our own name: spreading them over proxies would hide who asks, which the
rules forbid and which got four of our addresses blocked.

To move the syncs back to `.11` (block lifted): `ssh build 'pm2 delete
ecosystem.sync.config.js && pm2 save'`, remove `WFM_SYNC_ENABLED=false` from
`.11`'s `.env`, then `pm2 restart` the six syncs there. Never run both copies:
two price syncs would double the request rate.

### Fixed egress recovery (2026-10-23)

The sync host also started receiving Cloudflare challenges on October 18.
Both direct IPs and sampled authenticated pool proxies failed. The database
tunnel and processes stayed healthy, but no price updates were saved for five
days. The owned `box83` host could still fetch both v2 orders and v1 statistics.

The API and sync hosts now use a dedicated, loopback-only SOCKS tunnel to
`box83` (`83.147.54.179`). `ecosystem.egress.config.js` registers
`warframe-egress-proxy`; SSH keepalives and PM2 restart it after a disconnect.
Each host has its own `/root/.ssh/warframe_wfm_egress` key. On the egress host,
each public key is authorized with:

```
restrict,port-forwarding,permitopen="api.warframe.market:443",command="/bin/false" <public-key>
```

Set in each caller host's private `.env`:

```dotenv
WFM_PROXY_URL=socks5h://127.0.0.1:27028
WFM_EGRESS_SSH_TARGET=root@83.147.54.179
WFM_EGRESS_SSH_KEY=/root/.ssh/warframe_wfm_egress
WFM_EGRESS_PORT=27028
WFM_V1_STATS=true
```

`socks5://` is also accepted and normalized to remote DNS, preserving the SSH
hostname restriction. Only `api.warframe.market` uses this fixed proxy. WFCD
and GitHub requests retain their existing transport. A failed tunnel never
falls back to the blocked direct IP. Keep the rotating pool disabled.

The two hosts share one upstream budget: prices 1.2 RPS, auctions 0.1, live
0.5, API 0.3, and four WFM one-shots at 0.15 each, totaling at most 2.7 RPS.
The API host's WFM syncs must remain parked. Rates include retries and statistics.
`WFM_V1_STATS=true` restores real 48-hour volume and averages; only enable it
after a successful JSON response from that endpoint, since access may differ
by egress. Do not treat a new orders timestamp as proof statistics refreshed.

After deploying, update/build the sync host too with the command above. Verify
both transports through the tunnel, then confirm advancing stored timestamps:

The production TypeScript build excludes test files and fixtures. The sync
host only needs root dependencies; frontend-only Vue test imports must not
force installing or building Nuxt there. Jest still uses the base tsconfig.

```bash
ssh build 'curl --socks5-hostname 127.0.0.1:27028 -s -o /dev/null -w "%{http_code}\n" https://api.warframe.market/v2/orders/item/ash_prime_set'
ssh build 'pm2 logs warframe-offbox-sync-prices --lines 12 --nostream'
curl -s https://warframe.digitalshopuy.com/health
```

Inspect several catalogue rows and their `market.last_completed` too. The
sync processes oldest prices first, so a five-day backlog needs a full sweep;
`/health` reports the newest update, not coverage of the whole catalogue.

### Egress challenged too (2026-10-25) — the 429s were the warning

Prices stopped at 2026-10-25 16:37 UTC: Cloudflare challenged `box83`, two
days after the cutover. Both earlier blocks had the same precursor. The
auctions sync's v1 `/auctions/search` answered **~1,000 429s per day** at its
0.3 RPS budget (Oct 14–18 on `.10`, Oct 23–25 through `box83`). Prices
rarely got one. Each 429 cost a 5 s pause and was retried up to 25 times
(5 client attempts × 5 `syncSingleRiven` attempts). After a few days of that,
Cloudflare escalated to a challenge for the whole IP, and every caller on it
stopped, prices included.

Now a 429 halves the caller's rate and pauses it 30 s, doubling per further
429 (`WfmRateLimiter.rateLimited`); successes slowly restore it. Auctions run
at 0.1 RPS. Count 429s before trusting a new egress:

```bash
ssh build 'grep -c " 429 " /root/.pm2/logs/warframe-offbox-sync-*-out.log'
# per-minute summary of the incremental price sync (saved/failed/queue/blocked)
ssh build 'pm2 logs warframe-offbox-sync-prices --lines 20 --nostream | grep "last min"'
```

A steady stream of 429s means a block is coming; a handful per day is fine.
Moving the syncs to yet another IP while they still draw 429s just loses that
IP too. When every egress is challenged, the breakers probe once per 15
minutes and resume on their own once warframe.market lifts the challenge.

### Egress moved to box147 (2026-10-27)

With the 429 back-off deployed and `box83` still challenged, both hosts'
egress moved to `box147` (147.93.146.232, also the cold standby). Its root
`authorized_keys` holds the two egress public keys (`warframe-wfm-egress-sync`
from `.10`, `warframe-wfm-egress-api` from `.11`) with the same
`restrict,port-forwarding,permitopen="api.warframe.market:443",command="/bin/false"`
prefix, so they can reach nothing else. The API key also carries
`permitopen="ws.warframe.market:443"` for the live feed's new-orders socket.
Both hosts' `.env` now read `WFM_EGRESS_SSH_TARGET=root@147.93.146.232`; v1
statistics answer JSON there.

The live socket used to connect directly from `.11` through the (disabled)
proxy pool. It retried every 4 s with no logging, so while `.11` was
challenged it made ~21,600 refused handshakes a day. It now uses
`WFM_PROXY_URL`, sends an identifying User-Agent (Cloudflare challenges an
empty one), backs off from 4 s up to 15 minutes, and logs each failure:
`pm2 logs warframe-live | grep "wfm socket"`. `/health` on the live host
reports `wfmSocket`.

To change the egress host, edit `.env`, then recreate the tunnel. A plain
`pm2 restart` keeps the old SSH arguments:

```bash
# .10 (root)
ssh build 'cd /opt/warframe-sync && set -a && . ./.env && set +a && pm2 delete warframe-egress-proxy && pm2 start ecosystem.sync.config.js --only warframe-egress-proxy && pm2 save'
# .11 (debian10)
ssh wpsocket 'cd /home/debian10/warframe && sudo pm2 delete warframe-egress-proxy && sudo pm2 start ecosystem.config.js --only warframe-egress-proxy && sudo pm2 save'
```

Restart the long-running syncs afterwards so their breakers do not wait out
the remaining cooldown.

### Root cause found, egress moved to gsearch (2026-11-20)

Prices froze again on 2026-11-04 02:21 UTC: Cloudflare challenged `box147`
(first seen by `warframe-live` at 01:36 UTC). Nobody acted on the open
`stale-prices` issue for 16 days. On 2026-11-20 every IP we had used (.10,
.11, box83, box147) was still challenged, for honest and browser-like
requests alike. Each new egress lasted less: box83 two days, box147 eight.

The cause was our client, not the IPs. warframe.market's third-party rules
(https://docs.warframe.market/docs/rules/overview/) say: *"Applications that
hide their identity, impersonate browsers, or intentionally make traffic
difficult to classify may be blocked"*, and *"We may restrict applications that
are primarily website clones, data mirrors"*, and they ask for incremental
updates. We sent randomized Chrome user-agents per request, `sec-ch-ua`,
`sec-fetch-*`, a forged `Origin`/`Referer: https://warframe.market`,
`x-requested-with`, a fake session id and shuffled TLS ciphers, and we
re-downloaded the whole catalogue (~3,900 items × orders + statistics) around
the clock at ~2.1–2.7 RPS. (The v1 statistics endpoint never needed the forged
referer: it answers `200` to an honest client.)

Fixed in code (v2.0.0 of the client):

- **Honest identity** on every warframe.market request: REST through undici
  and axios, plus the live WebSocket. One dedicated User-Agent, nothing
  browser-like, Node's default TLS, no "human" jitter. Callers can only add
  `Language`/`Platform`/`Crossplay`/`Content-Type`/`Authorization`
  (`services/WfmIdentity.ts`).
- **Incremental price sync** (`sync_prices.ts` +
  `services/PriceRefreshScheduler.ts`): one `/v2/orders/recent` call a minute
  marks items with new orders; the scheduler refreshes new items first, then
  items with fresh orders (at most every 15 min), then liquid ≤2 h, active ≤6 h
  and empty ≤24 h. When nothing is due it sends nothing. The process runs 6 h,
  then pm2 restarts it.
- **Lower budgets**: prices 0.6, live 0.25, server 0.1, auctions 0.1,
  one-shots 0.1–0.15, so about 1 RPS continuous across both hosts.
- **A failed fetch is not an empty market.** A challenged or failed request
  used to come back as all-zero prices and be logged as "Skipped (invalid
  data)". Now it is `failed` and retried after a back-off.
- **Diagnosis + nagging**: the sync's heartbeat feeds `/health.prices_sync`.
  The uptime monitor quotes it in the `stale-prices` issue, mentions the repo
  owner, and mentions them again every 24 h while prices stay stale.

Egress: the API and sync hosts now tunnel through **gsearch**
(`104.234.204.107`, sshd on **2223**, chosen by the user). Its root
`authorized_keys` holds both egress keys with the same `restrict,...`
prefixes as box147. Each `.env` sets:

```dotenv
WFM_EGRESS_SSH_TARGET=root@104.234.204.107
WFM_EGRESS_SSH_PORT=2223
```

Recreate the tunnel as above (`pm2 delete warframe-egress-proxy` + `start
--only`). Only move to another IP **after** the traffic itself is fixed.

gsearch works, but warframe.market answers it slowly: 40–100 s per request,
sometimes a 502, against under 2 s from a residential IP. It also challenges
any non-honest User-Agent from that IP. That is about 3 items a minute.

### Egress lanes: several addresses at once (2026-12-31)

One address capped the sync at the address's own budget and its own latency.
Since 2026-12-31 warframe.market traffic spreads over **lanes**
(`services/WfmEgressPool.ts`): one proxy per lane, one budget per lane, and a
lane that gets challenged is parked alone. The honest User-Agent, the endpoints
and the scheduler do not change.

Measured before the change: through gsearch one request took 40–90 s; through
one InstantProxies endpoint 1.6 s, 120 of 120 requests at 0.6 req/s with no 429
and no challenge. After the change the sync does about 2.0 starts/s over 4
InstantProxies addresses, each at 0.5 req/s; the home egress stays as the last
lane (its answers take 1-3 s from the home PC, 40-90 s while it falls through
to the slow server).

Config lives in the sync host's `.env` only (the API host keeps one egress):

```dotenv
WFM_LANE_INSTANTPROXIES=true     # lanes from INSTANTPROXIES_USER/PASS + INSTANTPROXIES2_*
WFM_LANE_TARGET=4                # addresses to pick, spread over both orders
WFM_LANE_RPS=0.5                 # per address, well under the documented 3 req/s
WFM_PROXY_URL=socks5h://127.0.0.1:27030   # stays the LAST lane and the fallback
```

`/health.prices_sync.lanes` reports `healthy`/`total`; the sync's own status
line lists every parked lane with its reason. To go back to one address: unset
`WFM_LANE_PROXIES` and `WFM_LANE_INSTANTPROXIES` and restart the sync — the
single egress behaviour is the default. `WFM_MAX_RPS` stays the per-process
ceiling and equals the sum of the lane budgets (4 x 0.5 = 2.0), so the host
total stays under the documented 3 req/s.

### Home PC egress (2026-11-20, the owner's choice)

To get full speed while a clean server is found, the sync host prefers a
reverse tunnel from the owner's always-on home PC (`DESKTOP-JOBR7GS`, the
"OMEN 15"; residential IP) and falls back to gsearch when that PC is off.
It first ran on the owner's laptop (`OMEN-17-EDUARDO`, port 27040); that was
retired the same day: process stopped, Startup entry, files and key removed,
key line deleted from `.10`. Both machines share the home connection, so
warframe.market saw no change of IP.

```
sync processes ──socks5h──▶ 127.0.0.1:27030  warframe-egress-failover (services/SocksFailover.ts)
                              ├─ 1st: 127.0.0.1:27041  reverse dynamic tunnel from the OMEN 15 (scripts/pc-egress/)
                              └─ 2nd: 127.0.0.1:27028  warframe-egress-proxy → gsearch
```

- **PC side** (`ssh omen15`, user `tuvie`, PowerShell; `omen15-ts` over
  Tailscale): `%LOCALAPPDATA%\warframe-egress\pc-egress-tunnel.ps1` loops
  `ssh -N -R 127.0.0.1:27041 root@167.148.41.10 -p 2223` with
  `PermitRemoteOpen=api.warframe.market:443 ws.warframe.market:443`, so the PC
  serves SOCKS only to warframe.market: no LAN, no other site (verified:
  `curl --socks5-hostname 127.0.0.1:27041 https://example.com` fails). The
  scheduled task `WarframeEgressTunnel` (`install-task.ps1`: at startup, S4U,
  so no logon or stored password is needed; restarts every minute if it dies)
  runs it in session 0 and it logs to `tunnel.log` beside the script. Its
  `known_hosts` there was seeded from `.10`'s real host key, so it uses
  `StrictHostKeyChecking=yes`.
- **Key**: `~/.ssh/warframe_egress` on the PC (generated there; the private
  key never left it), authorized on `.10` root as
  `restrict,port-forwarding,permitlisten="127.0.0.1:27041",permitopen="127.0.0.1:9",command="/usr/local/sbin/warframe-pc-egress-free 27041"`.
  The tunnel session (`-N`) runs no command; connecting WITHOUT `-N` runs only
  the forced command, which kills a stale sshd listener on 27041 left behind
  after a dropped connection (`.10`'s sshd has `ClientAliveInterval 0`). The
  loop does that before each reconnect. The key opens no shell, so the PC holds
  no root access to `.10`.
- **Sync host**: `.env` sets `WFM_EGRESS_FAILOVER_UPSTREAMS=omen15=127.0.0.1:27041,gsearch=127.0.0.1:27028`
  and `WFM_PROXY_URL=socks5h://127.0.0.1:27030`. `warframe-egress-failover`
  picks per connection the first upstream that answers the SOCKS greeting
  within 4 s; a silent one is skipped for 60 s. It never reacts to
  warframe.market's answers: a challenge still opens the breaker.
  `pm2 logs warframe-egress-failover` shows each switch (`using omen15` /
  `using gsearch`). After changing the upstreams:
  `set -a; . ./.env; set +a; pm2 startOrRestart ecosystem.egress.config.js --only warframe-egress-failover --update-env`
  and check `/proc/$(pm2 pid warframe-egress-failover)/environ`.
- **The API host (`.11`, live feed) stays on gsearch**, which limits how much
  of the owner's IP is exposed.
- **Statistics**: `.10` runs `WFM_V1_STATS=true`. v1 statistics answer
  through the PC but hang through gsearch. Each statistics call now times out
  after 20 s with no retry, and a failure keeps the item's stored
  volume/avg_price instead of writing zeros (`MarketService.getItemPrices`).
  So a fallback to gsearch costs speed, not data. Statistics double the
  requests per item: ~18 items/min at the 0.6 RPS budget.
- **To retire it** (e.g. a clean server is ready): on the PC
  `Unregister-ScheduledTask -TaskName WarframeEgressTunnel -Confirm:$false`
  (then stop the running `powershell`/`ssh` children) and delete
  `%LOCALAPPDATA%\warframe-egress`, remove the `warframe-omen15-egress` line from
  `.10`'s `/root/.ssh/authorized_keys`, unset `WFM_EGRESS_FAILOVER_UPSTREAMS`,
  point `WFM_PROXY_URL` back at `socks5h://127.0.0.1:27028`, then
  `pm2 delete warframe-egress-failover` and restart the syncs.
- The owner accepted the risk: if warframe.market flags this IP, the owner's
  own browsing of warframe.market gets challenged too. The traffic is the
  same honest, budgeted client, about 0.7 RPS at most. The
user's rotating proxy pools (ProxyScrape, InstantProxies) must never carry
warframe.market traffic. One dedicated static IP is acceptable as a manual
standby egress. For questions or an unblock request, use warframe.market's
Discord (linked from the rules page), and say who we are (the User-Agent
names the site and the repo).

## What now protects this, and what each layer does not do

| Layer | Covers | Does **not** cover |
| --- | --- | --- |
| `cloudflare/worker.js` — edge cache + outage shield | Visitors keep seeing the last good data for **7 days** after the origin dies; a branded offline page instead of Cloudflare's 1033 when even that is gone | Writes and `/me` (per-user, never cached). Data is frozen while it is engaged. |
| `.github/workflows/uptime.yml` — uptime monitor | Detects origin death **within ~10-20 min** and opens a GitHub issue; runs on GitHub, not on the box | It only tells you. Recovery is manual. |
| `scripts/prod-bootstrap.sh` — boot resilience | A reboot brings pm2 + cloudflared + mongod back on its own; a wedged API is restarted by the watchdog | A VM that is powered off at the host. |
| `deploy.yml` smoke check | A deploy that builds but cannot serve fails the run instead of silently shipping | Anything after the deploy finishes. |
| `/health` (uncached) | Truthful liveness for the monitor, watchdog and smoke check | — |

**None of these can keep the site up if the VM is off.** They shorten the outage
(you learn in minutes, not days), soften it (visitors see data, not an error),
and make recovery automatic once the box returns. Genuinely surviving a dead
host needs a second origin — see below.

### Deploying the Worker (do this once; it is not automated)

The Worker is **not** deployed by CI. After editing `cloudflare/worker.js`:

1. Cloudflare dashboard → **Workers & Pages** → the worker → **Quick edit** →
   paste `cloudflare/worker.js` → **Deploy**.
2. **Routes** — it must be attached to *both* hostnames, or the one that is
   missing has no protection at all:
   - `warframe.digitalshopuy.com/*`
   - `tennoledger.com/*`
3. Verify with a GET (HEAD requests bypass the Worker):
   `curl -sD - -o /dev/null https://warframe.digitalshopuy.com/health | grep -i x-edge-cache`
   must return `BYPASS` because health is uncached. No header = not routed.
4. Do **not** also run the dashboard Cache Rule from `cloudflare-cache.md` on the
   same paths — one or the other.

The Worker retains outage backups for seven days, but responses served from a
backup (`x-edge-cache: STALE-ON-ERROR`) send `Cache-Control: no-store`. The long
retention applies only inside the Worker; browsers must retry when the origin
recovers. This also applies to backups written before the header fix. Verify
both outage paths without interrupting production:
`npm test -- --runInBand cloudflare/worker.test.ts`.

Every origin subrequest uses `fetch(request, { cache: "no-store" })`, including
private requests and fail-open recovery. This bypasses a second CDN cache while
the Worker retains its own explicit fresh/backup cache. It prevents an old
dashboard Cache Rule from feeding stale data back into a Worker cache miss;
recovery no longer depends on editing that rule or purging the entire zone.

Also turn on **Caching → Configuration → Always Online**, a free second net that
serves an Internet Archive snapshot if everything else fails.

### If you need to survive a dead host

A **cold standby** exists on `box147` (`147.93.146.232`, different provider),
prepared during the 2026-09-29 outage and then stopped. Everything lives under
`/opt/warframe-standby/` and nothing is registered with that box's pm2 while
idle:

| Path | What |
| --- | --- |
| `repo/` | shallow clone of `main`, built (`dist/` + `app/.output/`) |
| `repo/.env` | standby env — `MONGODB_URI=…127.0.0.1:27018`, `PROXY_LESS=true`, **no `REDIS_URL`** |
| `db/` | data dir of an isolated mongod on `127.0.0.1:27018` (box147's own mongod on 27017 is someone else's, auth-protected) |
| `ecosystem.standby.config.js` | pm2 apps named `warframe-standby-*`, Node 24 via `/root/.nvm` |

Bring it up:

```bash
ssh box147
cd /opt/warframe-standby/repo && git pull --ff-only && export PATH=/root/.nvm/versions/node/v24.21.0/bin:$PATH \
  && npm ci && npm run build; (cd app && npm ci && npm run build)   # tsc may exit 1 on an app/ file — it still emits dist/
cd /opt/warframe-standby && pm2 start ecosystem.standby.config.js --only warframe-standby-mongod
pm2 start ecosystem.standby.config.js --only "warframe-standby-server,warframe-standby-app,warframe-standby-sync-items,warframe-standby-sync-drops,warframe-standby-sync-rivens,warframe-standby-sync-translations"
# after sync-items finishes: warframe-standby-sync-prices, warframe-standby-sync-foundry
```

Gotchas learned bringing it up (build ~10 min; data refresh ~40 min items +
~35 min prices on an empty db):

- **Keep it off prod Redis.** box147 *hosts* one of prod's Redis instances; a
  standby with an empty db writing through `CacheService` would poison the
  shared cache for when the real origin returns.
- **Proxyless → throttle the price sync.** The proxy pool
  (`localhost:3030/proxy_list`) lives on the prod box. `sync_prices` defaults to
  `CONCURRENCY=50` and 429-storms warframe.market without it; the standby
  ecosystem pins `CONCURRENCY=3 MIN_DELAY=300 MAX_DELAY=600` (~1.9 items/s).
- **No accounts — same as prod today.** As of 2026-09-29 the prod `.env` has no
  `FIREBASE_*` vars either, so `/me*` answers `503 {"error":"auth disabled"}`
  on both; the app is local-first and degrades. Once Firebase is configured on
  prod, copy the same vars into the standby `.env`.

**Failover** (not yet exercised): Cloudflare Zero Trust → Networks → Tunnels →
the warframe tunnel → copy the connector token, then on box147
`pm2 start cloudflared --name warframe-standby-tunnel -- tunnel --no-autoupdate run --token <token>`.
A second connector on the same tunnel shares traffic with the prod connector,
so **delete `warframe-standby-tunnel` the moment `.11` answers again** —
otherwise visitors are split across two databases. Stand down with
`pm2 delete` on every `warframe-standby-*` app; keep `db/` so the next bring-up
starts warm.

Still missing for a *real* failover: a replica-set member or nightly
`mongodump` shipped off-box (accounts, portfolios and alerts exist only in the
prod db).

---

## Incident log

**2026-08-21 — prod VPS offline at the host.** Both hostnames served Cloudflare
error 1033 for days. Root cause: the VM at `167.148.41.11` was not running —
InterServer node maintenance; the neighbouring `.10` was down with it, while
`167.148.41.5` in the same `/24` answered normally, and the last deploy
(2026-07-29) had succeeded. Nothing detected it; it was found by hand. The edge
Worker's stale backup was capped at 24h and had long expired, and it was never
routed at the frontend hostname at all. Everything in the table above was built
in response.

**2026-08-22 — the box came back and the stack did not.** The host finished
maintenance and the VM booted with cloudflared and mongod healthy, so the tunnel
was up and both hostnames returned `502`: nothing was listening behind it. All
24 pm2 apps were down.

Cause: the only pm2 unit wired to boot was a 2021-vintage
`pm2-debian10.service` with `User=debian10` but `Environment=PM2_HOME=/root/.pm2`
— a combination pm2 cannot run. It died with `TypeError: Cannot read properties
of undefined (reading 'uid')`, systemd retried 5 times, hit "Start request
repeated too quickly", and gave up. `pm2-root.service` did not exist, so nothing
else tried. The apps were never coming back without a human.

Fixed by `pm2 resurrect` from the intact dump, then `scripts/prod-bootstrap.sh`
to install `pm2-root.service`, unlink the broken unit, and raise cloudflared from
`Restart=on-failure` to `Restart=always`. Note this second incident was invisible
to the edge shield: the tunnel was healthy, so Cloudflare had a live origin
returning `502` — which is exactly the case the uptime monitor's `/health` probe
catches and a "is the site loading" check does not.

**2026-09-29 — provider network outage (~2h20m).** Both hostnames served `530` /
error 1033 from ~05:23 to 07:43 UTC. The uptime monitor opened issue #4 at 05:25
UTC, two minutes in. Root cause: vShield "Network outage — VDSPRO & VDS USA"
(Major, ~62 NY/LA nodes *Host unreachable* since 05:23 UTC). `.11` did not answer
ARP even from `.10` on the same `/24`, while `.10` sat on an unaffected node. The
InterServer panel showed the VM as *Running* throughout, and its *Restart* never
reached the guest: `.11` came back with 38 days of uptime, cloudflared, mongod
and all 25 pm2 apps still up, so no recovery steps were needed. A cold standby
was built on box147 during the outage (section above) but traffic was never
switched: no Cloudflare credentials were on hand for the tunnel token, and the
edge Worker was still not routed (responses carried no `x-edge-cache`), so
visitors got the raw 1033 page rather than stale data.

**2026-10-02 → 2026-10-11 — prices frozen, warframe.market blocked us.** The
site stayed up, but no price was updated after 2026-10-02 18:13 UTC; noticed
9 days later. Two causes. (1) Our own traffic: `sync-prices` ran 50 parallel
requests rotated over ~3,500 ProxyScrape IPs with 5 retries each, `warframe-live`
polled ~50 req/s (150 items every 3 s, 10 retries), `sync-auctions` retried
too. warframe.market documents 3 req/s; Cloudflare started answering the prod IP
and the whole proxy pool with managed challenges (`cf-mitigated: challenge`),
while untouched IPs (`.10`, box147) still got 200. Our client labelled every
403 "Cloudflare block" and kept retrying, which kept the block fresh (25k pm2
restarts of sync-prices). (2) The v1 `/items/{slug}/statistics` endpoint now
answers third-party clients with `403 Deprecated`; v2 has no replacement.
Fix: stopped the three processes, then shipped a per-process limiter + breaker
for every warframe.market call (axios and undici), no retries on a challenge or
a plain 403, proxyless pacing budgets in `ecosystem.config.js`, price-sync
concurrency 50 → 4, and v1 statistics off by default (`WFM_V1_STATS`), carrying
each item's last stored volume/avg_price forward without using that stale
average to fence live prices.

**2026-11-04 → 2026-11-20 — prices frozen 16 days; root cause was our client.**
Cloudflare challenged the box147 egress at 01:36 UTC on 11-04 (prices stopped
02:21 UTC). The `stale-prices` issue opened 3 h later and sat unread. On 11-20
all four IPs we had ever used were still challenged, so the blocks do not lift
by themselves. warframe.market's published rules explained why: they block
clients that impersonate browsers or hide their identity, and restrict data
mirrors. Our client did both (randomized Chrome headers, forged
`Origin`/`Referer`, TLS cipher shuffling, a full-catalogue re-download at
~2.1–2.7 RPS around the clock). Fix: honest User-Agent everywhere
(`services/WfmIdentity.ts`), incremental price sync driven by
`/v2/orders/recent` (`services/PriceRefreshScheduler.ts`), ~1 RPS total budget,
failed fetches no longer logged as empty markets, a `/health.prices_sync`
heartbeat, daily owner mentions on the stale issue, and the egress moved to
gsearch (104.234.204.107:2223). See "Root cause found, egress moved to
gsearch" above.

**2026-11-20 (afternoon) — follow-ups once prices moved again.** The nightly
`sync-items` had failed at 05:00 UTC on the old challenged egress (rerun by hand
through the home PC: catalogue complete, 3893 items). Continuous price updates
exposed two frontend faults that frozen prices had hidden: the freshness notice
judged every item by one 3 h threshold, so with the incremental sync it read
"Some market prices may be outdated" permanently (now per-tier, see
`app/app/utils/market-freshness.ts`); and SWR-cached HTML hydrated against a
separately cached, newer `_payload.json`, so 17 market pages logged hydration
mismatches (payloads are now inline: `experimental.payloadExtraction: false`,
and the dead `cache:nuxt:payload` copies, 82 MB of the shared 192 MB Redis, are
discarded). The home egress moved from the owner's laptop to the always-on
OMEN 15 ("Home PC egress" above). Web Push alerts were switched on (VAPID keys
in the API host's `.env`).

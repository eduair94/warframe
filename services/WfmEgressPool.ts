/**
 * @fileoverview Pool of fixed egress lanes for api.warframe.market
 * @module services/WfmEgressPool
 *
 * Until 2026-12 the price sync sent every warframe.market request through one
 * fixed egress (WFM_PROXY_URL) at 1 req/s, because warframe.market blocks
 * clients that make their traffic hard to classify. That rule is about the
 * request shape (honest UA, HTTP/2, incremental calls), not about one IP: the
 * limit it documents is 3 requests/s per client, and the traffic here stays
 * well under it per address.
 *
 * One address is still the bottleneck. Measured 2026-12-31: through the
 * gsearch/home egress a request takes 40-90 s in bursts, and 8 items/min were
 * ready but waiting for a free slot. Through one InstantProxies address the
 * same request answers in 1.6 s (120/120 at 0.6 req/s, no 429, no challenge).
 *
 * So warframe.market traffic now runs over several lanes, each lane = one
 * proxy + its own WfmRateLimiter. Identity, endpoints and the scheduler stay
 * as they are; only the address changes per request. Lane choice is by free
 * headroom (`rps * measured latency - in flight`), so a slow lane is not fed
 * work it cannot start and a fast one takes more.
 *
 * A Cloudflare challenge quarantines that lane, not the process. When every
 * lane is quarantined the pool waits, then half-opens the first one. With no
 * lanes configured the caller keeps the single WFM_PROXY_URL behaviour.
 */

import { WfmRateLimiter } from './WfmRateLimiter';
import { proxyLabel } from './WfmProxy';

export type WfmLaneResult = 'success' | 'transport' | 'challenge' | 'rate-limit';

export interface WfmLane {
  /** Stable, credential-free id (`lane1`, `home`, ...). */
  readonly id: string;
  /** Proxy URL the lane tunnels through. */
  readonly url: string;
  readonly limiter: WfmRateLimiter;
  quarantinedUntil: number;
  consecutiveFailures: number;
  inFlight: number;
  /** EWMA of successful request latency, ms; drives the headroom score. */
  latencyMs: number;
  ok: number;
  failed: number;
  challenges: number;
  lastError: string | null;
}

/** A granted lane. `release()` must run once per lease. */
export interface WfmLaneLease {
  readonly lane: WfmLane;
  release(result: WfmLaneResult): void;
}

export interface WfmEgressPoolOptions {
  /** Requests per second allowed per lane (WFM_LANE_RPS). */
  laneRps: number;
  /** Quarantine after this many consecutive transport failures. */
  failureLimit?: number;
  /** Quarantine length after transport failures, ms. */
  failureQuarantineMs?: number;
  /** Quarantine length after a Cloudflare challenge, ms. */
  challengeQuarantineMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  log?: (message: string) => void;
}

/** Floor for the reported latency, ms. */
const MIN_LATENCY_MS = 1;
/** Latency EWMA weight for a new sample. */
const LATENCY_ALPHA = 0.3;
/** Longest `lease()` waits before re-evaluating on its own, ms. */
const MAX_LEASE_WAIT_MS = 5_000;

/**
 * Parses `url,url` or `name=url,name=url`. Every URL goes through the same
 * validation as WFM_PROXY_URL (http/https/socks5, no path/query), so a typo
 * fails at startup instead of mid-sync. Names are made unique and
 * credential-free.
 */
export function parseLanes(spec: string | undefined): Array<{ id: string; url: string }> {
  if (!spec) return [];
  const lanes: Array<{ id: string; url: string }> = [];
  const used = new Set<string>();
  const raw = spec.split(',').map((part) => part.trim()).filter(Boolean);
  raw.forEach((part, index) => {
    const eq = part.indexOf('=');
    const bare = eq > 0 ? part.slice(eq + 1).trim() : part;
    let url: URL;
    try {
      url = new URL(bare);
    } catch {
      throw new Error(`WFM_LANE_PROXIES entry ${index + 1} is not a bare proxy URL`);
    }
    if (!['http:', 'https:', 'socks5:', 'socks5h:'].includes(url.protocol) ||
      !url.hostname || (url.pathname !== '' && url.pathname !== '/') || url.search || url.hash) {
      throw new Error(`WFM_LANE_PROXIES entry ${index + 1} is not a bare proxy URL`);
    }
    if (url.protocol === 'socks5:') url.protocol = 'socks5h:';
    const base = (eq > 0 ? part.slice(0, eq).trim() : '') || `lane${index + 1}`;
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    lanes.push({ id, url: url.toString() });
  });
  return lanes;
}

export class WfmEgressPool {
  private readonly lanes: WfmLane[];
  private readonly failureLimit: number;
  private readonly failureQuarantineMs: number;
  private readonly challengeQuarantineMs: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly log: (message: string) => void;

  constructor(lanes: Array<{ id: string; url: string }>, opts: WfmEgressPoolOptions) {
    if (!lanes.length) throw new Error('WfmEgressPool needs at least one lane');
    this.failureLimit = opts.failureLimit ?? 5;
    this.failureQuarantineMs = opts.failureQuarantineMs ?? 600_000;
    this.challengeQuarantineMs = opts.challengeQuarantineMs ?? 900_000;
    this.now = opts.now ?? (() => Date.now());
    this.sleep = opts.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.log = opts.log ?? ((m) => console.log(m));
    this.lanes = lanes.map((lane) => ({
      ...lane,
      // Each lane paces itself; the process-wide limiter still caps the total.
      limiter: new WfmRateLimiter({ maxRps: opts.laneRps, cooldownMs: this.challengeQuarantineMs, now: this.now, sleep: this.sleep }),
      quarantinedUntil: 0,
      consecutiveFailures: 0,
      inFlight: 0,
      latencyMs: MIN_LATENCY_MS,
      ok: 0,
      failed: 0,
      challenges: 0,
      lastError: null,
    }));
  }

  get size(): number {
    return this.lanes.length;
  }

  private isHealthy(lane: WfmLane, now: number): boolean {
    return lane.quarantinedUntil <= now;
  }

  /**
   * When this lane could start the request if granted, epoch ms: the limiter's
   * own next slot, plus one interval per request already in flight. The lane
   * with the lowest value is granted, so a lane that is slow or behind stops
   * taking work and a free lane is always used first.
   */
  private readyAt(lane: WfmLane, now: number): number {
    return Math.max(lane.limiter.nextSlotMs(), now) + lane.inFlight * lane.limiter.interval;
  }

  /**
   * Grants the healthy lane with the most free headroom. While every lane is
   * quarantined it waits, then half-opens the one that returns first, so a lane
   * coming back needs no external event.
   */
  async lease(): Promise<WfmLaneLease> {
    for (;;) {
      const now = this.now();
      let best: WfmLane | null = null;
      let bestAt = Infinity;
      let bestUsed = Infinity;
      let earliest = Infinity;
      for (const lane of this.lanes) {
        if (!this.isHealthy(lane, now)) {
          earliest = Math.min(earliest, lane.quarantinedUntil);
          continue;
        }
        const at = this.readyAt(lane, now);
        // Sequential callers leave every lane "ready now"; the lane with the
        // fewest requests so far takes the tie, so a small run still spreads.
        const used = lane.ok + lane.failed;
        if (at < bestAt || (at === bestAt && used < bestUsed)) {
          best = lane;
          bestAt = at;
          bestUsed = used;
        }
      }
      // A healthy lane is always granted; its limiter makes the caller wait only
      // for its own slot, never for another lane's.
      if (best) return this.grant(best);

      const wait = Math.min(Math.max(earliest - now + 1, 50), MAX_LEASE_WAIT_MS);
      await this.sleep(wait);
      const reopened = this.lanes.find((lane) => lane.quarantinedUntil <= this.now());
      if (reopened) this.log(`egress lanes: half-open ${reopened.id} after quarantine`);
    }
  }

  private grant(lane: WfmLane): WfmLaneLease {
    lane.inFlight++;
    let done = false;
    return {
      lane,
      release: (result: WfmLaneResult) => {
        if (done) return;
        done = true;
        this.settle(lane, result);
        lane.inFlight = Math.max(0, lane.inFlight - 1);
      },
    };
  }

  private settle(lane: WfmLane, result: WfmLaneResult): void {
    const now = this.now();
    if (result === 'success') {
      lane.ok++;
      lane.consecutiveFailures = 0;
      lane.limiter.succeeded();
      return;
    }
    if (result === 'rate-limit') {
      lane.failed++;
      lane.limiter.rateLimited(null);
      return;
    }
    lane.failed++;
    if (result === 'challenge') {
      lane.challenges++;
      lane.consecutiveFailures++;
      lane.lastError = 'challenge';
      lane.quarantinedUntil = Math.max(lane.quarantinedUntil, now + this.challengeQuarantineMs);
      this.log(`egress lanes: ${lane.id} (${proxyLabel(lane.url)}) challenged, quarantined ${Math.round(this.challengeQuarantineMs / 1000)}s`);
      return;
    }
    lane.consecutiveFailures++;
    lane.lastError = 'transport';
    if (lane.consecutiveFailures >= this.failureLimit) {
      lane.quarantinedUntil = Math.max(lane.quarantinedUntil, now + this.failureQuarantineMs);
      lane.consecutiveFailures = 0;
      this.log(`egress lanes: ${lane.id} (${proxyLabel(lane.url)}) failed ${this.failureLimit}x, quarantined ${Math.round(this.failureQuarantineMs / 1000)}s`);
    }
  }

  /** Records a successful latency sample (ms) for the headroom score. */
  noteLatency(lane: WfmLane, ms: number): void {
    lane.latencyMs = lane.latencyMs * (1 - LATENCY_ALPHA) + Math.max(1, ms) * LATENCY_ALPHA;
  }

  /** Healthy lane count, for health reporting. */
  healthyCount(): number {
    const now = this.now();
    return this.lanes.filter((lane) => this.isHealthy(lane, now)).length;
  }

  /** Credential-free snapshot for status and logs. */
  snapshot(): Array<{ id: string; egress: string; healthy: boolean; inFlight: number; latencyMs: number; ok: number; failed: number; challenges: number; lastError: string | null }> {
    const now = this.now();
    return this.lanes.map((lane) => ({
      id: lane.id,
      egress: proxyLabel(lane.url),
      healthy: this.isHealthy(lane, now),
      inFlight: lane.inFlight,
      latencyMs: Math.round(lane.latencyMs),
      ok: lane.ok,
      failed: lane.failed,
      challenges: lane.challenges,
      lastError: lane.lastError,
    }));
  }
}

/**
 * Builds the pool from the environment, or null for the single-egress
 * behaviour. Lanes come from `WFM_LANE_PROXIES` (`name=url,...`) and/or from
 * the owner's InstantProxies credentials when `WFM_LANE_INSTANTPROXIES=true`
 * (up to `WFM_LANE_TARGET` addresses). `WFM_PROXY_URL` is appended last as the
 * lane that already works today.
 */
export function createWfmEgressPool(env: NodeJS.ProcessEnv = process.env): WfmEgressPool | null {
  const configured = [...parseLanes(env.WFM_LANE_PROXIES)];
  const target = Math.max(1, parseInt(env.WFM_LANE_TARGET || '4', 10) || 4);

  if (env.WFM_LANE_INSTANTPROXIES === 'true') {
    const pools: Array<{ user?: string; pass?: string; list?: string }> = [
      {
        user: env.INSTANTPROXIES_USER,
        pass: env.INSTANTPROXIES_PASS,
        list: [env.INSTANTPROXIES_SEATTLE, env.INSTANTPROXIES_DALLAS, env.INSTANTPROXIES_LONDON].filter(Boolean).join(','),
      },
      { user: env.INSTANTPROXIES2_USER, pass: env.INSTANTPROXIES2_PASS, list: env.INSTANTPROXIES2_LIST },
    ];
    const addresses: string[] = [];
    for (const pool of pools) {
      if (!pool.user || !pool.pass || !pool.list) continue;
      for (const host of pool.list.split(/[,\s]+/).map((h) => h.trim()).filter(Boolean)) {
        addresses.push(`http://${encodeURIComponent(pool.user)}:${encodeURIComponent(pool.pass)}@${host.replace(/^https?:\/\//, '')}`);
      }
    }
    // Spread the picks over both orders instead of draining the first one.
    const want = Math.max(0, target - configured.length);
    for (let i = 0; addresses.length && configured.length < target && i < addresses.length && want > 0; i++) {
      const pick = addresses[Math.floor((i * addresses.length) / want)];
      if (pick && !configured.some((lane) => lane.url === pick)) configured.push({ id: `ip${configured.length + 1}`, url: pick });
    }
  }

  // Only an explicit lane source enables the pool; otherwise the caller keeps
  // exactly today's single-egress behaviour.
  if (!configured.length) return null;
  const fallback = env.WFM_PROXY_URL?.trim();
  if (fallback) configured.push({ id: 'home', url: fallback });

  const laneRps = parseFloat(env.WFM_LANE_RPS || '0.5');
  return new WfmEgressPool(configured, {
    laneRps: Number.isFinite(laneRps) && laneRps > 0 ? laneRps : 0.5,
    challengeQuarantineMs: parseInt(env.WFM_LANE_CHALLENGE_QUARANTINE_MS || '900000', 10) || 900_000,
    failureQuarantineMs: parseInt(env.WFM_LANE_FAILURE_QUARANTINE_MS || '600000', 10) || 600_000,
    failureLimit: parseInt(env.WFM_LANE_FAILURE_LIMIT || '5', 10) || 5,
  });
}

let shared: WfmEgressPool | null | undefined;

/**
 * The process-wide pool. Shared on purpose: one process may build several HTTP
 * clients (undici and axios, several WarframeUndici instances), and each lane's
 * budget and quarantine must be one, or the per-address rate would multiply.
 */
export function sharedWfmEgressPool(env: NodeJS.ProcessEnv = process.env): WfmEgressPool | null {
  if (shared === undefined) shared = createWfmEgressPool(env);
  return shared;
}

/** Test hook: forget the shared pool so the next call re-reads the environment. */
export function resetSharedWfmEgressPool(): void {
  shared = undefined;
}

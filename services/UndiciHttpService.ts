/**
 * @fileoverview HTTP service using undici for high-performance HTTP requests
 * @module services/UndiciHttpService
 *
 * Single Responsibility: Handle all HTTP communication using undici library
 *
 * This service provides a robust HTTP client with:
 * - Native HTTP/2 support via undici
 * - Automatic retry with exponential backoff
 * - Proxy rotation support (never for warframe.market)
 * - Browser-like headers for other hosts; warframe.market only ever gets the
 *   project's honest identity (services/WfmIdentity.ts)
 * - Compression handling (gzip, deflate, brotli)
 *
 * @example
 * ```typescript
 * const httpService = new UndiciHttpService();
 * const data = await httpService.get<IWarframeItemsResponse>('https://api.warframe.market/v1/items');
 * ```
 */

import { Agent, Dispatcher, ProxyAgent, request } from 'undici';
import { createBrotliDecompress, createGunzip, createInflate } from 'zlib';
import { AntiDetection, ProxyRotation } from '../anti-detection';
import { sleep } from '../Express/config';
import { IHttpClient, IHttpRequestOptions } from '../interfaces/http.interface';
import { HeaderService } from './HeaderService';
import { ProxyManagerAdapter } from './ProxyManagerAdapter';
import { createSocksConnector } from './SocksConnector';
import { WfmLaneLease, WfmLaneResult, sharedWfmEgressPool } from './WfmEgressPool';
import { wfmRequestHeaders } from './WfmIdentity';
import { proxyLabel, readWfmProxyUrl } from './WfmProxy';
import {
  WfmNonRetryableError,
  WfmRateLimiter,
  isCloudflareChallenge,
  isWfmUrl,
  parseRetryAfterMs,
  wfmRateLimiter,
} from './WfmRateLimiter';

// Debug mode - set DEBUG=true or DEBUG=warframe:* for verbose logging
import { DEBUG } from '../debug';

/**
 * Configuration options for UndiciHttpService
 */
export interface IUndiciHttpServiceConfig {
  /** Maximum retry attempts (default: 10) */
  maxRetries?: number;
  /** Minimum delay between requests in ms (default: 500) */
  minDelay?: number;
  /** Maximum delay between requests in ms (default: 2000) */
  maxDelay?: number;
  /** Whether to use proxies (default: true unless PROXY_LESS=true) */
  useProxies?: boolean;
  /** Keep-alive timeout in ms (default: 10000) */
  keepAliveTimeout?: number;
  /** Pacing/breaker for api.warframe.market (default: the process-wide limiter) */
  wfmLimiter?: WfmRateLimiter;
}

/**
 * Default configuration values
 */
const DEFAULT_CONFIG: Required<IUndiciHttpServiceConfig> = {
  maxRetries: 10,
  minDelay: 500,
  maxDelay: 2000,
  useProxies: true,
  keepAliveTimeout: 10000,
  wfmLimiter: wfmRateLimiter
};

/** How many requests between periodic proxy-stats log lines (D11, DEBUG-gated) */
const STATS_LOG_INTERVAL = 50;

/**
 * TLS for warframe.market: Node's defaults plus HTTP/2 via ALPN. From a
 * datacenter egress (gsearch, 2026-11-20) api.warframe.market answers HTTP/2
 * and leaves HTTP/1.1 requests hanging after the TLS handshake (no first byte
 * in 45 s); other API users reported the same. undici speaks HTTP/2 whenever
 * the socket negotiates `h2`, including through the custom SOCKS connector.
 */
export const WFM_TLS_OPTIONS: Readonly<{ ALPNProtocols: string[] }> = Object.freeze({
  ALPNProtocols: ['h2', 'http/1.1'],
});

/** A warframe.market refusal, before the caller decides how to end the attempt. */
interface WfmRefusal {
  kind: WfmLaneResult | 'forbidden';
  nonRetryable: boolean;
  message: string;
}

/**
 * Inactivity limit for one warframe.market request (undici's default is 5 min).
 * A slow-walked egress can take ~60 s to answer; past this the attempt fails and
 * the caller (e.g. the price scheduler) retries later instead of holding a worker.
 */
export function wfmRequestTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
  const ms = Number(env.WFM_REQUEST_TIMEOUT_MS);
  return Number.isFinite(ms) && ms >= 5_000 ? ms : 90_000;
}

/**
 * HTTP Service using undici for high-performance requests
 *
 * @implements {IHttpClient}
 */
export class UndiciHttpService implements IHttpClient {
  /** Service configuration */
  private readonly config: Required<IUndiciHttpServiceConfig>;

  /** Header generation service */
  private readonly headerService: HeaderService;

  /** Proxy manager for rotation */
  private readonly proxyManager: ProxyManagerAdapter;

  /**
   * Fixed, explicitly configured WFM egress (single-egress mode). Used when no
   * lane pool is configured; see services/WfmEgressPool.ts for the multi-lane
   * mode, which keeps this URL as its last lane.
   */
  private readonly wfmProxyUrl = readWfmProxyUrl();

  /** Lane pool (WFM_LANE_PROXIES / WFM_LANE_INSTANTPROXIES), or null for one egress. */
  private readonly wfmPool = sharedWfmEgressPool();

  /**
   * One kept-alive dispatcher per lane URL. Reusing the socket matters through a
   * proxy: InstantProxies drops a lane after a burst of fresh connections, which
   * quarantined five lanes in one minute on 2026-12-31. A failed lane's
   * dispatcher is dropped so the next attempt connects fresh.
   */
  private readonly laneDispatchers = new Map<string, Dispatcher>();

  /** Per-request inactivity limit for warframe.market (see wfmRequestTimeoutMs). */
  private readonly wfmTimeoutMs = wfmRequestTimeoutMs();

  /** Requests handled so far, for periodic stats logging (D11) */
  private requestCount = 0;

  /**
   * Creates a new UndiciHttpService instance
   *
   * @param config - Service configuration options
   * @param proxyManager - Optional custom proxy manager
   */
  constructor(
    config: IUndiciHttpServiceConfig = {},
    proxyManager?: ProxyManagerAdapter
  ) {
    this.config = {
      ...DEFAULT_CONFIG,
      ...config,
      useProxies: config.useProxies ?? (process.env.PROXY_LESS !== 'true')
    };
    this.headerService = new HeaderService();
    this.proxyManager = proxyManager ?? new ProxyManagerAdapter(this.config.useProxies);

    if (DEBUG) {
      console.log(`✓ UndiciHttpService initialized - Proxies: ${this.config.useProxies ? 'enabled' : 'disabled'}`);
    }
  }

  /**
   * Adds a random delay between requests to appear more human-like
   *
   * @param min - Minimum delay in milliseconds
   * @param max - Maximum delay in milliseconds
   */
  async addRandomDelay(
    min: number = this.config.minDelay,
    max: number = this.config.maxDelay
  ): Promise<void> {
    const delay = Math.floor(Math.random() * (max - min + 1)) + min;
    await sleep(delay);
  }

  /**
   * Picks the next proxy, skipping ones with a poor recent success rate
   * (ProxyRotation.shouldAvoidProxy) for up to 5 attempts before giving up
   * and using whatever came back last - mirrors HttpService's axios-path
   * avoidance loop, previously only wired on that path.
   *
   * @private
   */
  private getUsableProxy(): string | null {
    let proxy = this.proxyManager.getProxy();
    let attempts = 0;
    while (proxy && this.proxyManager.shouldAvoid(proxy) && attempts < 5) {
      proxy = this.proxyManager.getProxy();
      attempts++;
    }
    return proxy;
  }

  /**
   * Records a failed request against a proxy and bans it once its failure
   * rate crosses the ProxyRotation threshold, persisting to banned.txt via
   * the legacy Proxies class. Previously ProxyRotation tracked performance
   * but nothing ever called banProxy, so banned.txt never self-populated.
   *
   * @private
   */
  private recordProxyFailure(proxy: string): void {
    if (proxy === this.wfmProxyUrl) return;
    ProxyRotation.recordProxyPerformance(proxy, false);
    if (ProxyRotation.shouldAvoidProxy(proxy)) {
      this.proxyManager.banProxy(proxy);
      if (DEBUG) console.log(`🚫 Proxy banned after repeated failures: ${proxyLabel(proxy)}`);
    }
  }

  /**
   * Logs a compact proxy-performance snapshot every STATS_LOG_INTERVAL
   * requests (D11 monitoring - previously only retry status codes were
   * logged; rotations, bans and aggregate stats were invisible).
   *
   * @private
   */
  private maybeLogStats(proxy: string | null): void {
    this.requestCount++;
    if (!DEBUG || !proxy || proxy === this.wfmProxyUrl || this.requestCount % STATS_LOG_INTERVAL !== 0) return;
    const stats = ProxyRotation.getProxyStats(proxy);
    console.log(`📊 Proxy stats @request ${this.requestCount} [${proxyLabel(proxy)}]: ${stats.success} ok / ${stats.failures} failed`);
  }

  /**
   * Creates a dispatcher for the request: a SOCKS5-aware Agent when the
   * proxy is socks5://, a ProxyAgent for http(s):// proxies, or a plain
   * Agent for the direct/proxyless path. Non-warframe.market requests get
   * rotated TLS options (D9). warframe.market requests use Node's default TLS
   * (its rules block clients that make their traffic hard to classify, see
   * services/WfmIdentity.ts) and offer HTTP/2 (WFM_TLS_OPTIONS).
   *
   * @param proxy - Proxy URL string, or null for a direct connection
   * @param wfm - True for a warframe.market API request
   * @returns undici Dispatcher
   * @private
   */
  private createDispatcher(proxy: string | null, wfm = false): Dispatcher {
    const tlsOptions: Record<string, unknown> = wfm ? { ...WFM_TLS_OPTIONS } : AntiDetection.getTLSOptions();

    if (proxy) {
      if (proxy.startsWith('socks5://') || proxy.startsWith('socks5h://') || proxy.startsWith('socks4://')) {
        return new Agent({
          // The custom connector does its own TLS: ALPN comes from tlsOptions.
          connect: createSocksConnector(proxy, tlsOptions),
          allowH2: wfm,
          keepAliveTimeout: this.config.keepAliveTimeout,
          keepAliveMaxTimeout: this.config.keepAliveTimeout
        });
      }
      return new ProxyAgent({
        uri: proxy,
        keepAliveTimeout: this.config.keepAliveTimeout,
        keepAliveMaxTimeout: this.config.keepAliveTimeout,
        // requestTls is the connector undici's ProxyAgent uses for the final
        // TLS handshake to the origin through the tunnel (see undici's
        // proxy-agent.js kConnectEndpoint) - the generic `connect` option is
        // not read by ProxyAgent at all, so this must be requestTls. undici's
        // buildConnector sets ALPN from `allowH2`, overriding ALPNProtocols.
        requestTls: (wfm ? { allowH2: true } : tlsOptions) as any
      });
    }

    return new Agent({
      connect: wfm ? {} : tlsOptions,
      allowH2: wfm,
      keepAliveTimeout: this.config.keepAliveTimeout,
      keepAliveMaxTimeout: this.config.keepAliveTimeout
    });
  }

  /** Kept-alive dispatcher for a lane (created once, dropped when the lane fails). */
  private laneDispatcher(url: string, wfm: boolean): Dispatcher {
    let dispatcher = this.laneDispatchers.get(url);
    if (!dispatcher) {
      dispatcher = this.createDispatcher(url, wfm);
      this.laneDispatchers.set(url, dispatcher);
    }
    return dispatcher;
  }

  /** Destroys a lane's kept-alive dispatcher so the lane reconnects from zero. */
  private dropLaneDispatcher(url: string): void {
    const dispatcher = this.laneDispatchers.get(url);
    if (!dispatcher) return;
    this.laneDispatchers.delete(url);
    dispatcher.destroy().catch(() => {});
  }

  /**
   * Generates request headers. warframe.market gets only the project's honest
   * identity (services/WfmIdentity.ts); other hosts keep the browser-like set.
   *
   * @param customHeaders - Optional custom headers to merge
   * @param wfm - True for a warframe.market API request
   * @returns Complete headers object
   * @private
   */
  private getRequestHeaders(customHeaders?: Record<string, string>, wfm = false): Record<string, string> {
    if (wfm) return wfmRequestHeaders(customHeaders);
    const browserHeaders = this.headerService.generateHeaders();
    const antiDetectionHeaders = AntiDetection.getBrowserHeaders();

    return {
      ...browserHeaders,
      ...antiDetectionHeaders,
      'Accept': 'application/json',
      'Accept-Encoding': 'gzip, deflate, br',
      'Cache-Control': 'no-cache',
      'Pragma': 'no-cache',
      ...customHeaders
    };
  }

  /**
   * Decompresses response body based on content encoding
   *
   * @param body - Response body stream
   * @param contentEncoding - Content-Encoding header value
   * @returns Decompressed string
   * @private
   */
  private async decompressResponse(
    body: AsyncIterable<Uint8Array>,
    contentEncoding: string | undefined
  ): Promise<string> {
    const chunks: Uint8Array[] = [];
    for await (const chunk of body) {
      chunks.push(chunk as Uint8Array);
    }
    const buffer = Buffer.concat(chunks);

    if (contentEncoding === 'gzip') {
      return this.decompressGzip(buffer);
    } else if (contentEncoding === 'deflate') {
      return this.decompressDeflate(buffer);
    } else if (contentEncoding === 'br') {
      return this.decompressBrotli(buffer);
    }

    return buffer.toString('utf8');
  }

  /**
   * Decompresses gzip content
   * @private
   */
  private async decompressGzip(buffer: Buffer): Promise<string> {
    const gunzip = createGunzip();
    gunzip.write(buffer);
    gunzip.end();

    const decompressed: Uint8Array[] = [];
    for await (const chunk of gunzip) {
      decompressed.push(chunk as Uint8Array);
    }
    return Buffer.concat(decompressed).toString('utf8');
  }

  /**
   * Decompresses deflate content
   * @private
   */
  private async decompressDeflate(buffer: Buffer): Promise<string> {
    const inflate = createInflate();
    inflate.write(buffer);
    inflate.end();

    const decompressed: Uint8Array[] = [];
    for await (const chunk of inflate) {
      decompressed.push(chunk as Uint8Array);
    }
    return Buffer.concat(decompressed).toString('utf8');
  }

  /**
   * Decompresses brotli content
   * @private
   */
  private async decompressBrotli(buffer: Buffer): Promise<string> {
    const brotli = createBrotliDecompress();
    brotli.write(buffer);
    brotli.end();

    const decompressed: Uint8Array[] = [];
    for await (const chunk of brotli) {
      decompressed.push(chunk as Uint8Array);
    }
    return Buffer.concat(decompressed).toString('utf8');
  }

  /**
   * Calculates retry delay with jittered exponential backoff (D8 - previously
   * this was pure exponential with no randomization, making retry timing
   * predictable). Uses "half jitter": uniformly random within the top half
   * of the exponential window, so waits stay meaningful while avoiding both
   * a predictable fixed delay and a near-zero degenerate case.
   *
   * @param attempt - Current attempt number
   * @param statusCode - HTTP status code
   * @returns Delay in milliseconds
   * @private
   */
  private getRetryDelay(attempt: number, statusCode: number): number {
    const baseDelay = statusCode === 429 ? 2000 : 1000;
    const maxDelay = statusCode === 429 ? 30000 : 10000;
    const capped = Math.min(baseDelay * Math.pow(2, attempt - 1), maxDelay);
    return capped / 2 + Math.random() * (capped / 2);
  }

  /**
   * Performs a GET request with retry logic
   *
   * @template T - Expected response type
   * @param url - Request URL
   * @param options - Request options
   * @returns Promise resolving to response data
   */
  async get<T>(url: string, options: IHttpRequestOptions = {}): Promise<T> {
    const maxRetries = options.maxRetries ?? this.config.maxRetries;
    let lastError: Error | null = null;

    const wfm = isWfmUrl(url);

    // Paced once per logical request (not per retry - retries use their own
    // error-driven backoff below). Previously only MarketService/RivenService
    // added this at the orchestration layer for orders/stats/weapon pacing,
    // so any other call site (e.g. getAllItems) got no delay at all.
    // warframe.market is paced by its limiter instead; a "human" jitter only
    // made an honest client look like one pretending to be a person.
    if (!wfm) await this.addRandomDelay();

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      let proxy: string | null = null;
      let dispatcher: Dispatcher | undefined;
      /** Lane dispatchers are kept for the next request; others are destroyed. */
      let keepDispatcher = false;
      const attemptStartedAt = Date.now();
      let lease: WfmLaneLease | null = null;
      /** Hand the lane back once, whatever way this attempt ends. */
      const settle = (result: WfmLaneResult) => {
        const lane = lease;
        lease = null;
        if (!lane) return;
        if (result !== 'success') this.dropLaneDispatcher(lane.lane.url);
        lane.release(result);
      };
      try {
        // Every attempt (retries included) takes a warframe.market slot, so no
        // amount of concurrency or retrying can exceed the process's RPS budget.
        if (wfm) {
          await this.config.wfmLimiter.acquire();
          if (this.wfmPool) {
            lease = await this.wfmPool.lease();
            await lease.lane.limiter.acquire();
          }
        }

        proxy = lease?.lane.url ?? ((wfm && this.wfmProxyUrl) || this.getUsableProxy());
        if (lease) {
          dispatcher = this.laneDispatcher(proxy!, wfm);
          keepDispatcher = true;
        } else {
          dispatcher = this.createDispatcher(proxy, wfm);
        }
        const headers = this.getRequestHeaders(options.headers, wfm);
        this.maybeLogStats(proxy);

        if (DEBUG) {
          const proxyInfo = proxyLabel(proxy);
          console.log(`Attempt ${attempt} using: ${proxyInfo}`);
        }

        const response = await request(url, {
          dispatcher,
          headers,
          ...(wfm ? { headersTimeout: options.timeout ?? this.wfmTimeoutMs, bodyTimeout: options.timeout ?? this.wfmTimeoutMs } : {})
        });

        if (DEBUG) {
          console.log(`Response status: ${response.statusCode}`);
        }

        if (wfm && (response.statusCode === 403 || response.statusCode === 429)) {
          const refusal = this.handleWfmRefusal(response, await response.body.text().catch(() => ''), proxy);
          // A plain 403 is the endpoint's fault, not the lane's.
          settle(refusal.kind === 'forbidden' ? 'success' : refusal.kind);
          if (refusal.nonRetryable) throw new WfmNonRetryableError(refusal.message, response.statusCode);
        }

        // Handle retryable status codes
        if (response.statusCode === 403 || response.statusCode === 429 || response.statusCode >= 500) {
          const statusName = response.statusCode === 403 ? 'Forbidden'
            : response.statusCode === 429 ? 'Rate limit'
            : 'Server error';

          console.log(`⚠️  ${response.statusCode} ${statusName} (attempt ${attempt}/${maxRetries})`);

          if (proxy) {
            this.recordProxyFailure(proxy);
          }
          // A 5xx is the lane's problem, not warframe.market's identity.
          if (response.statusCode >= 500) settle('transport');
          // Reset session on block/rotation (D10) - previously only wired on
          // the axios path, so undici (the client every sync script uses)
          // kept reusing the same session id/counter after a block.
          if (!wfm) AntiDetection.resetSession();

          if (attempt < maxRetries) {
            const delay = this.getRetryDelay(attempt, response.statusCode);
            if (DEBUG) {
              console.log(`⏳ Waiting ${Math.round(delay)}ms before retry...`);
            }
            await sleep(delay);
            continue;
          }
          throw new Error(`All ${maxRetries} attempts failed with ${response.statusCode} errors`);
        }

        if (response.statusCode >= 400) {
          throw new Error(`HTTP ${response.statusCode}`);
        }

        if (wfm) {
          this.config.wfmLimiter.succeeded();
          if (lease) this.wfmPool?.noteLatency(lease.lane, Date.now() - attemptStartedAt);
          settle('success');
        }

        // Decompress and parse response
        const contentEncoding = response.headers['content-encoding'] as string | undefined;
        const responseText = await this.decompressResponse(
          response.body as AsyncIterable<Uint8Array>,
          contentEncoding
        );

        let data: T;
        try {
          data = JSON.parse(responseText);
        } catch (parseError) {
          console.log('Response text (first 200 chars):', responseText.substring(0, 200));
          throw new Error(`Failed to parse JSON: ${(parseError as Error).message}`);
        }

        // Mark proxy as successful
        if (proxy && proxy !== this.wfmProxyUrl) {
          ProxyRotation.recordProxyPerformance(proxy, true);
        }

        if (DEBUG) {
          console.log(`✅ Success! Got data with keys: [${Object.keys(data as object).map(k => `'${k}'`).join(', ')}]`);
        }
        return data;

      } catch (error) {
        if ((error as any)?.nonRetryable) throw error;
        lastError = error as Error;
        if (DEBUG) {
          console.log(`❌ Attempt ${attempt} failed:`, (error as Error).message);
        }

        if (attempt < maxRetries) {
          const base = Math.min(1000 * attempt, 5000);
          const delay = base / 2 + Math.random() * (base / 2);
          if (DEBUG) {
            console.log(`⏳ Waiting ${Math.round(delay)}ms before next attempt...`);
          }
          await sleep(delay);
        }
      } finally {
        // A throw (transport error, parse error) still hands the lane back.
        settle('transport');
        // Non-lane attempts own their Agent and must free it. Error/refusal
        // paths may leave an unread response body: close() would wait for it,
        // keeping the channel alive indefinitely. Destroy also releases those
        // incomplete streams. Lane dispatchers stay for the next request.
        if (!keepDispatcher) await dispatcher?.destroy().catch(() => {});
      }
    }

    throw lastError || new Error(`All ${maxRetries} attempts failed`);
  }

  /**
   * Classifies a 403/429 from warframe.market. A Cloudflare challenge opens the
   * breaker and is never retried: retrying (or rotating proxies) is what turned
   * rate limiting into the 2026-10-02 block. A plain 403 is an API refusal
   * (the v1 endpoints answer `Deprecated`), also final. A 429 slows the whole
   * process (WfmRateLimiter.rateLimited) before the normal retry.
   *
   * @private
   */
  private handleWfmRefusal(
    response: { statusCode: number; headers: Record<string, unknown> },
    body: string,
    proxy: string | null
  ): WfmRefusal {
    const { statusCode, headers } = response;
    if (isCloudflareChallenge(statusCode, headers, body)) {
      if (proxy) this.recordProxyFailure(proxy);
      // With other lanes up, only this lane is parked (the caller's lease
      // quarantines it). With one lane left, the process-wide breaker opens.
      if (!this.wfmPool || this.wfmPool.healthyCount() <= 1) this.config.wfmLimiter.tripBlocked();
      const until = new Date(this.config.wfmLimiter.blockedUntilMs()).toISOString();
      console.log(`⛔ warframe.market Cloudflare challenge (${statusCode}) - ` +
        (this.wfmPool && this.wfmPool.healthyCount() > 1 ? `lane ${proxyLabel(proxy)} parked` : `pausing all requests until ${until}`));
      return {
        kind: 'challenge',
        nonRetryable: true,
        message: `Cloudflare challenge from warframe.market (${statusCode})`,
      };
    }
    if (statusCode === 403) {
      return { kind: 'forbidden', nonRetryable: true, message: `HTTP 403 from warframe.market: ${body.slice(0, 80).trim()}` };
    }
    this.config.wfmLimiter.rateLimited(parseRetryAfterMs(headers['retry-after']));
    return { kind: 'rate-limit', nonRetryable: false, message: `HTTP 429 from warframe.market` };
  }

  /**
   * Performs a POST request with retry logic
   *
   * @template T - Expected response type
   * @param url - Request URL
   * @param data - Request body data
   * @param options - Request options
   * @returns Promise resolving to response data
   */
  async post<T>(url: string, data: unknown, options: IHttpRequestOptions = {}): Promise<T> {
    const maxRetries = options.maxRetries ?? this.config.maxRetries;
    let lastError: Error | null = null;

    const wfm = isWfmUrl(url);
    if (!wfm) await this.addRandomDelay();

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      let proxy: string | null = null;
      let dispatcher: Dispatcher | undefined;
      /** Lane dispatchers are kept for the next request; others are destroyed. */
      let keepDispatcher = false;
      const attemptStartedAt = Date.now();
      let lease: WfmLaneLease | null = null;
      const settle = (result: WfmLaneResult) => {
        const lane = lease;
        lease = null;
        if (!lane) return;
        if (result !== 'success') this.dropLaneDispatcher(lane.lane.url);
        lane.release(result);
      };
      try {
        if (wfm) {
          await this.config.wfmLimiter.acquire();
          if (this.wfmPool) {
            lease = await this.wfmPool.lease();
            await lease.lane.limiter.acquire();
          }
        }
        proxy = lease?.lane.url ?? ((wfm && this.wfmProxyUrl) || this.getUsableProxy());
        if (lease) {
          dispatcher = this.laneDispatcher(proxy!, wfm);
          keepDispatcher = true;
        } else {
          dispatcher = this.createDispatcher(proxy, wfm);
        }
        const headers = this.getRequestHeaders({
          'Content-Type': 'application/json',
          ...options.headers
        }, wfm);
        this.maybeLogStats(proxy);

        const response = await request(url, {
          method: 'POST',
          dispatcher,
          headers,
          body: JSON.stringify(data),
          ...(wfm ? { headersTimeout: options.timeout ?? this.wfmTimeoutMs, bodyTimeout: options.timeout ?? this.wfmTimeoutMs } : {})
        });

        if (wfm && (response.statusCode === 403 || response.statusCode === 429)) {
          const refusal = this.handleWfmRefusal(response, await response.body.text().catch(() => ''), proxy);
          settle(refusal.kind === 'forbidden' ? 'success' : refusal.kind);
          if (refusal.nonRetryable) throw new WfmNonRetryableError(refusal.message, response.statusCode);
        }

        if (response.statusCode === 403 || response.statusCode === 429 || response.statusCode >= 500) {
          if (proxy) this.recordProxyFailure(proxy);
          if (response.statusCode >= 500) settle('transport');
          if (!wfm) AntiDetection.resetSession();
          if (attempt < maxRetries) {
            await sleep(this.getRetryDelay(attempt, response.statusCode));
            continue;
          }
          throw new Error(`All ${maxRetries} attempts failed with ${response.statusCode} errors`);
        }

        if (response.statusCode >= 400) {
          throw new Error(`HTTP ${response.statusCode}`);
        }

        if (wfm) {
          this.config.wfmLimiter.succeeded();
          if (lease) this.wfmPool?.noteLatency(lease.lane, Date.now() - attemptStartedAt);
          settle('success');
        }
        if (proxy && proxy !== this.wfmProxyUrl) {
          ProxyRotation.recordProxyPerformance(proxy, true);
        }

        const contentEncoding = response.headers['content-encoding'] as string | undefined;
        const responseText = await this.decompressResponse(
          response.body as AsyncIterable<Uint8Array>,
          contentEncoding
        );

        return JSON.parse(responseText);

      } catch (error) {
        if ((error as any)?.nonRetryable) throw error;
        lastError = error as Error;
        if (attempt < maxRetries) {
          const base = Math.min(1000 * attempt, 5000);
          await sleep(base / 2 + Math.random() * (base / 2));
        }
      } finally {
        settle('transport');
        if (!keepDispatcher) await dispatcher?.destroy().catch(() => {});
      }
    }

    throw lastError || new Error(`All ${maxRetries} attempts failed`);
  }

  /**
   * Gets the proxy manager instance
   *
   * @returns ProxyManagerAdapter instance
   */
  getProxyManager(): ProxyManagerAdapter {
    return this.proxyManager;
  }

  /**
   * Gets the header service instance
   *
   * @returns HeaderService instance
   */
  getHeaderService(): HeaderService {
    return this.headerService;
  }
}

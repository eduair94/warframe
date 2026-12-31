/**
 * @fileoverview HTTP service with retry logic and anti-detection measures
 * @module services/HttpService
 * 
 * Single Responsibility: Handle all HTTP communication with external APIs
 * 
 * This service provides a robust HTTP client with:
 * - Automatic retry with exponential backoff
 * - Proxy rotation support
 * - Anti-detection headers
 * - Rate limiting respect
 */

import axios, { AxiosHeaders, AxiosInstance, AxiosError, CreateAxiosDefaults } from 'axios';
import axiosRetry from 'axios-retry';
import { IHttpClient, IHttpRequestOptions, IHttpServiceConfig, IProxyManager } from '../interfaces/http.interface';
import { HeaderService } from './HeaderService';
import { sleep } from '../Express/config';
import { AntiDetection, ProxyRotation } from '../anti-detection';
import { ProxyAgent } from 'proxy-agent';
import { WfmLaneLease, WfmLaneResult, sharedWfmEgressPool } from './WfmEgressPool';
import { wfmRequestHeaders } from './WfmIdentity';
import { proxyLabel, readWfmProxyUrl } from './WfmProxy';
import {
  WfmRateLimiter,
  isCloudflareChallenge,
  isWfmUrl,
  parseRetryAfterMs,
  wfmRateLimiter,
} from './WfmRateLimiter';

// Debug mode - set DEBUG=true or DEBUG=warframe:* for verbose logging
import { DEBUG } from '../debug';

/**
 * Default configuration values
 */
const DEFAULT_CONFIG: Required<IHttpServiceConfig> = {
  baseUrl: '',
  timeout: 30000,
  maxRetries: 100,
  minDelay: 500,
  maxDelay: 2000,
  useProxies: true
};

/**
 * HTTP status codes that should trigger a retry
 */
const RETRYABLE_STATUS_CODES = [403, 429, 500, 502, 503, 504];

/**
 * HTTP Service implementing retry logic and anti-detection measures
 * 
 * @implements {IHttpClient}
 * 
 * @example
 * ```typescript
 * const httpService = new HttpService(proxyManager, {
 *   baseUrl: 'https://api.warframe.market/v1',
 *   maxRetries: 5
 * });
 * 
 * const items = await httpService.get<IWarframeItemsResponse>('/items');
 * ```
 */
export class HttpService implements IHttpClient {
  /** Axios instance for HTTP requests */
  private readonly axiosInstance: AxiosInstance;

  /** Header generation service */
  private readonly headerService: HeaderService;

  /** Service configuration */
  private readonly config: Required<IHttpServiceConfig>;

  /** Proxy manager for rotation */
  private readonly proxyManager: IProxyManager | null;

  /** Pacing/breaker for api.warframe.market */
  private readonly wfmLimiter: WfmRateLimiter;

  private readonly wfmProxyUrl = readWfmProxyUrl();
  private readonly wfmProxyAgent = this.wfmProxyUrl
    ? new ProxyAgent({ getProxyForUrl: () => this.wfmProxyUrl! })
    : null;

  /** Lane pool (services/WfmEgressPool.ts); takes precedence over the single egress. */
  private readonly wfmPool = sharedWfmEgressPool();
  /** One cached proxy agent per lane URL, built on first use. */
  private readonly laneAgents = new Map<string, ProxyAgent>();
  /** Lease and start time of the warframe.market request being sent, by axios config. */
  private readonly laneLeases = new WeakMap<object, { lease: WfmLaneLease; startedAt: number }>();

  /**
   * Creates a new HttpService instance
   * 
   * @param proxyManager - Optional proxy manager for rotating proxies
   * @param config - Service configuration options
   */
  constructor(
    proxyManager: IProxyManager | null = null,
    config: IHttpServiceConfig & { wfmLimiter?: WfmRateLimiter } = {}
  ) {
    const { wfmLimiter, ...httpConfig } = config;
    this.proxyManager = proxyManager;
    this.config = { ...DEFAULT_CONFIG, ...httpConfig };
    this.wfmLimiter = wfmLimiter ?? wfmRateLimiter;
    this.headerService = new HeaderService();

    // Create axios instance
    this.axiosInstance = this.createAxiosInstance();

    // Pace warframe.market + react to its blocks. Registered before axios-retry
    // so the request hook also runs on every retry and the response hook sees
    // the refusal before the retry decision.
    this.configureWfmProtection();

    // Configure retry behavior
    this.configureRetry();
  }

  /**
   * Routes every warframe.market request (retries included) through the
   * process-wide limiter, opens its breaker on a Cloudflare challenge and
   * slows the process on a 429. See WfmRateLimiter for why.
   *
   * @private
   */
  private configureWfmProtection(): void {
    this.axiosInstance.interceptors.request.use(async (requestConfig) => {
      if (isWfmUrl(this.axiosInstance.getUri(requestConfig))) {
        // Runs on every attempt, retries included, after axios merged the
        // instance defaults: whatever browser-like headers those or a retry
        // hook added, warframe.market only sees the honest identity.
        const current = requestConfig.headers && typeof (requestConfig.headers as any).toJSON === 'function'
          ? (requestConfig.headers as any).toJSON()
          : (requestConfig.headers ?? {});
        requestConfig.headers = new AxiosHeaders(wfmRequestHeaders(current));
        // axios-retry re-sends the same config object: hand back the previous
        // attempt's lane first, or its in-flight count would never drop.
        this.settleLane(requestConfig, 'transport');
        await this.wfmLimiter.acquire();
        if (this.wfmPool) {
          const lease = await this.wfmPool.lease();
          await lease.lane.limiter.acquire();
          this.laneLeases.set(requestConfig, { lease, startedAt: Date.now() });
          const agent = this.laneAgent(lease.lane.url);
          requestConfig.httpAgent = agent;
          requestConfig.httpsAgent = agent;
          requestConfig.proxy = false;
        }
        // Explicit WFM egress takes precedence over PROXY_LESS/pool settings.
        // A failed tunnel must fail the request, never fall back to the blocked host.
        if (!this.wfmPool && this.wfmProxyAgent) {
          requestConfig.httpAgent = this.wfmProxyAgent;
          requestConfig.httpsAgent = this.wfmProxyAgent;
          requestConfig.proxy = false;
        }
      }
      return requestConfig;
    });
    this.axiosInstance.interceptors.response.use((response) => {
      if (isWfmUrl(this.axiosInstance.getUri(response.config))) {
        this.wfmLimiter.succeeded();
        this.settleLane(response.config, 'success');
      }
      return response;
    }, (error: AxiosError) => {
      const res = error.response;
      if (res && error.config && isWfmUrl(this.axiosInstance.getUri(error.config))) {
        const body = typeof res.data === 'string' ? res.data : undefined;
        if (isCloudflareChallenge(res.status, res.headers as Record<string, unknown>, body)) {
          if (!this.wfmPool || this.wfmPool.healthyCount() <= 1) this.wfmLimiter.tripBlocked();
          this.settleLane(error.config, 'challenge');
        } else if (res.status === 429) {
          this.wfmLimiter.rateLimited(parseRetryAfterMs(res.headers['retry-after']));
          this.settleLane(error.config, 'rate-limit');
        } else if (res.status >= 500) {
          this.settleLane(error.config, 'transport');
        } else {
          // A plain 403 is the endpoint's fault, not the lane's.
          this.settleLane(error.config, 'success');
        }
      } else if (error.config) {
        // No response: connection, proxy or timeout failure.
        this.settleLane(error.config, 'transport');
      }
      return Promise.reject(error);
    });
  }

  /** Cached proxy agent for a lane URL (proxy-agent caches inside one instance). */
  private laneAgent(url: string): ProxyAgent {
    let agent = this.laneAgents.get(url);
    if (!agent) {
      agent = new ProxyAgent({ getProxyForUrl: () => url });
      this.laneAgents.set(url, agent);
    }
    return agent;
  }

  /** Hands the lane of a finished request back, once, with its outcome. */
  private settleLane(config: any, result: WfmLaneResult): void {
    const held = this.laneLeases.get(config);
    if (!held) return;
    this.laneLeases.delete(config);
    if (result === 'success') this.wfmPool?.noteLatency(held.lease.lane, Date.now() - held.startedAt);
    held.lease.release(result);
  }

  /**
   * True for a warframe.market 403: either a Cloudflare challenge or an API
   * refusal (v1 `Deprecated`). Neither may be retried - retrying a challenge is
   * what escalated rate limiting into the 2026-10-02 block.
   *
   * @private
   */
  private isFinalWfmRefusal(error: AxiosError): boolean {
    return error.response?.status === 403 && !!error.config && isWfmUrl(this.axiosInstance.getUri(error.config));
  }

  /**
   * Creates and configures the axios instance
   * 
   * @returns Configured axios instance
   * @private
   */
  private createAxiosInstance(): AxiosInstance {
    const axiosConfig: CreateAxiosDefaults = {
      timeout: this.config.timeout,
      headers: this.headerService.generateHeadersRecord(),
      maxRedirects: 5,
      validateStatus: (status) => status >= 200 && status < 300,
      maxContentLength: Infinity,
      maxBodyLength: Infinity,
      decompress: true
    };

    // Configure proxy if available
    if (this.proxyManager && this.config.useProxies) {
      const proxy = this.proxyManager.getProxy();
      const agent = this.proxyManager.getProxyAgent(proxy);

      if (agent) {
        axiosConfig.httpAgent = agent;
        axiosConfig.httpsAgent = agent;
        axiosConfig.proxy = false; // Disable axios proxy handling
        axiosConfig.timeout = 10000; // Shorter timeout for proxied requests
      }

      if (DEBUG) console.log('HttpService initialized with proxy:', proxyLabel(proxy));
    }

    return axios.create(axiosConfig);
  }

  /**
   * Configures axios-retry behavior
   * 
   * @private
   */
  private configureRetry(): void {
    axiosRetry(this.axiosInstance, {
      retries: this.config.maxRetries,
      shouldResetTimeout: true,

      retryDelay: (retryCount) => {
        // Exponential backoff with jitter
        const baseDelay = Math.pow(2, retryCount) * 1000;
        const jitter = Math.random() * 1000;
        return baseDelay + jitter;
      },

      retryCondition: (error) => {
        if (this.isFinalWfmRefusal(error)) return false;
        // Retry on network errors and specific status codes
        const status = error.response?.status;
        return (
          axiosRetry.isNetworkOrIdempotentRequestError(error) ||
          (status !== undefined && RETRYABLE_STATUS_CODES.includes(status))
        );
      },

      onRetry: (retryCount, error, requestConfig) => {
        this.handleRetry(retryCount, error, requestConfig);
      }
    });
  }

  /**
   * Handles retry logic including proxy rotation and header refresh
   * 
   * @param retryCount - Current retry attempt number
   * @param error - The error that triggered the retry
   * @param requestConfig - The request configuration
   * @private
   */
  private handleRetry(
    retryCount: number,
    error: AxiosError,
    requestConfig: any
  ): void {
    const status = error.response?.status;
    if (DEBUG) console.log(`⟳ Retry attempt ${retryCount} for status ${status || 'network error'}`);

    // Rotate proxy on specific errors
    if (status === 403 || status === 429 || status === 503) {
      this.rotateProxyOnError(requestConfig, status);
    }
  }

  /**
   * Rotates to a new proxy after an error
   * 
   * @param requestConfig - The request configuration to update
   * @param status - The HTTP status that triggered rotation
   * @private
   */
  private rotateProxyOnError(requestConfig: any, status: number): void {
    // Never rotate for warframe.market: its rules block traffic that is made
    // hard to classify, and rotation is what got the whole pool blocked.
    if (isWfmUrl(this.axiosInstance.getUri(requestConfig))) return;
    if (!this.proxyManager) return;

    // Record failure for current proxy
    if (status === 403) {
      const currentProxy = requestConfig.httpAgent?.proxy?.toString();
      if (currentProxy) {
        ProxyRotation.recordProxyPerformance(currentProxy, false);
      }
    }

    // Get new proxy, avoiding problematic ones
    let newProxy = this.proxyManager.getProxy();
    let attempts = 0;
    while (ProxyRotation.shouldAvoidProxy(newProxy) && attempts < 5) {
      newProxy = this.proxyManager.getProxy();
      attempts++;
    }

    if (DEBUG) console.log('↻ Rotating proxy to:', proxyLabel(newProxy));

    // Update request config with new proxy
    const proxyAgent = this.proxyManager.getProxyAgent(newProxy);
    requestConfig.httpAgent = proxyAgent;
    requestConfig.httpsAgent = proxyAgent;

    // Reset session and refresh headers
    AntiDetection.resetSession();
    requestConfig.headers = {
      ...requestConfig.headers,
      ...this.headerService.generateHeadersRecord(),
      ...AntiDetection.getBrowserHeaders()
    };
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
   * Performs a GET request with retry logic
   * 
   * @template T - Expected response type
   * @param url - Request URL (relative to baseUrl if configured)
   * @param options - Request options
   * @returns Promise resolving to response data
   */
  async get<T>(url: string, options: IHttpRequestOptions = {}): Promise<T> {
    await this.addRandomDelay();

    const fullUrl = this.config.baseUrl ? `${this.config.baseUrl}${url}` : url;

    const requestConfig: any = {
      headers: {
        ...this.headerService.generateHeadersRecord(),
        ...options.headers
      },
      timeout: options.timeout ?? this.config.timeout
    };

    // Add proxy agent if provided in options
    if (options.httpAgent) {
      requestConfig.httpAgent = options.httpAgent;
      requestConfig.httpsAgent = options.httpsAgent ?? options.httpAgent;
    }

    const response = await this.axiosInstance.get<T>(fullUrl, requestConfig);
    return response.data;
  }

  /**
   * Performs a POST request with retry logic
   * 
   * @template T - Expected response type
   * @param url - Request URL (relative to baseUrl if configured)
   * @param data - Request body data
   * @param options - Request options
   * @returns Promise resolving to response data
   */
  async post<T>(url: string, data: unknown, options: IHttpRequestOptions = {}): Promise<T> {
    await this.addRandomDelay();

    const fullUrl = this.config.baseUrl ? `${this.config.baseUrl}${url}` : url;

    const response = await this.axiosInstance.post<T>(fullUrl, data, {
      headers: {
        ...this.headerService.generateHeadersRecord(),
        'Content-Type': 'application/json',
        ...options.headers
      },
      timeout: options.timeout ?? this.config.timeout
    });

    return response.data;
  }

  /**
   * Gets the underlying axios instance for advanced use cases
   * 
   * @returns The axios instance
   */
  getAxiosInstance(): AxiosInstance {
    return this.axiosInstance;
  }

  /**
   * Gets fresh headers for manual request configuration
   * 
   * @returns Current browser-like headers
   */
  getHeaders(): Record<string, string> {
    return this.headerService.generateHeadersRecord();
  }
}

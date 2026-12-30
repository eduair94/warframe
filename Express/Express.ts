import bodyParser from "body-parser";
import cors from "cors";
import express, { NextFunction, Request, Response } from "express";
import { RecaptchaV2 } from "express-recaptcha";
import { ValidationChain, validationResult } from "express-validator";
import rateLimit from "express-rate-limit";
import * as http from "http";
import { bError } from "../utils";
import { reportError } from "../services/ErrorReporting";
import { INBOUND_RATE_LIMIT } from "../constants";
import {
  AuthedRequest,
  FunctionExpress,
  FunctionExpressAuth,
  FunctionExpressRes,
} from "./Express.interface";
import { cache } from "../services/CacheService";
import { firebaseAuth } from "../services/firebaseToken";
import { isDirectInternalRead } from "./internalReads";
import { ApiError } from "../services/publicApi/params";

// Default edge/L2 TTL for cached GET routes. The heavy aggregates cost ~20s of
// CPU to recompute, so a longer fresh window means far fewer recomputes on a
// busy/shared box (5-min staleness is fine — the sync jobs refresh the data on a
// slower cadence anyway). Stale-serve + background refresh keep responses fast
// across the window. Per-route overrides are allowed.
const DEFAULT_CACHE_TTL_SECONDS = parseInt(process.env.CACHE_TTL_SECONDS || "300", 10);

class Express {
  private port: number;
  private app: express.Application = express();
  private baseUrl: string;
  private recaptcha: RecaptchaV2;

  constructor(
    port: number,
    baseUrl: string,
    recaptchaKey: { siteKey: string; secretKey: string } = {
      siteKey: "",
      secretKey: "",
    }
  ) {
    this.baseUrl = baseUrl;
    this.port = port;
    if (recaptchaKey.siteKey) {
      this.recaptcha = new RecaptchaV2(
        recaptchaKey.siteKey,
        recaptchaKey.secretKey
      );
    }
    const origin = process.env.origin;
    console.log("ORIGIN", origin);
    this.app.use(cors());

    this.app.use(
      bodyParser.json({
        // The largest honest body is a question with three pictures (2.5 MB). It is read before the rate limit counts.
        limit: "10mb",
        // PayPal and Discord sign the bytes they send: keep them as they came (postWebhook).
        verify: (req: any, _res, buffer) => {
          if (/^\/(?:payments|discord)\//.test(req.url ?? "")) req.rawBody = buffer.toString("utf8");
        },
      })
    );
    this.app.set("trust proxy", true);
    this.app.use(bodyParser.urlencoded({ extended: false }));
    // Express answers an error nobody handled with its stack, server paths included, unless this says production.
    this.app.set("env", "production");
    // A body that cannot be read (broken JSON, too large) is the caller's mistake, answered in the API's own format.
    this.app.use((error: any, _req: Request, res: Response, next: NextFunction) => {
      if (!error?.type || !(error.status >= 400 && error.status < 500)) return next(error);
      res.status(error.status).json({ error: { code: "invalid_body", message: "The request body could not be read." } });
    });
    // Built-in throttling to prevent API abuse (README "API Optimization").
    // Direct local reads serve every SSR visitor and the cache warmer; they
    // must not consume a shared public-IP quota. Proxied traffic still counts,
    // and account/build routes retain this and their own stricter limiters.
    this.app.use(
      rateLimit({
        windowMs: INBOUND_RATE_LIMIT.WINDOW_MS,
        limit: INBOUND_RATE_LIMIT.MAX_REQUESTS,
        standardHeaders: true,
        legacyHeaders: false,
        message: { error: "Too many requests, please try again later." },
        // The public API and the MCP server count by account or by the address
        // Cloudflare saw (services/publicApi/routes.ts): hosted AI clients share
        // a few addresses, so this limit would make them pay for each other. The
        // same goes for Discord, whose bot counts by person (services/discord).
        skip: (req) => isDirectInternalRead(req) || /^\/(?:v1|mcp|discord)(?:\/|$)/.test(req.path),
      })
    );
    this.start();
  }

  public getApp(): express.Application {
    return this.app;
  }

  public getRecaptchaMiddleWare() {
    // Previously threw a TypeError if RECAPTCHA_SITE_KEY was unset (this.recaptcha
    // stays undefined in that case) - fall back to a no-op so callers don't crash.
    if (!this.recaptcha) return (req: Request, res: Response, next: () => void) => next();
    return this.recaptcha.middleware.verify;
  }

  /** The `{ error }` answer of a failed handler, reported on the way out. */
  private fail(route: string, e: any, fallback: string = "error") {
    reportError(e, route);
    return bError(e?.message || fallback);
  }

  /**
   * Lets Cloudflare's shared (edge) cache serve these JSON responses and, most
   * importantly, keep serving the last good copy when the origin errors or times
   * out (`stale-if-error`) — that is what keeps the site up during an origin blip
   * instead of showing "caído". `s-maxage` targets the shared cache; the browser
   * follows `max-age`.
   */
  private setEdgeCacheHeaders(res: Response, ttlSeconds: number): void {
    // `stale-while-revalidate` is the edge's grace window: after the s-maxage
    // fresh window lapses, Cloudflare keeps serving the last-good copy for this
    // many extra seconds while it revalidates in the BACKGROUND, so a user never
    // blocks on a (possibly very slow, ~40-75s on a starved box) origin recompute.
    // It was 60s — far too short: any quiet stretch longer than fresh+60s left the
    // next visitor to eat the full cold compute (or an SSR timeout -> blank page).
    // A wide grace (default 1h, env-tunable) means the edge can always answer
    // instantly while the origin catches up. Freshness is still bounded by
    // max-age/s-maxage; this only governs how long stale may cover a slow refresh.
    const swr = parseInt(process.env.CACHE_STALE_WHILE_REVALIDATE_SECONDS || "3600", 10);
    // Browser (`max-age`) is deliberately much shorter than the edge
    // (`s-maxage`): a browser that trusts a long max-age pins users to an
    // hours-old JSON snapshot (the "everything updated an hour ago" bug) with
    // no way for us to invalidate it. 60s keeps client traffic cheap while the
    // edge absorbs the load. NOTE: Cloudflare's zone-level "Browser Cache TTL"
    // must be "Respect Existing Headers", or CF inflates max-age (default 4h)
    // and reintroduces the bug.
    const browserMaxAge = parseInt(process.env.CACHE_BROWSER_MAX_AGE_SECONDS || "60", 10);
    res.set(
      "Cache-Control",
      `public, max-age=${browserMaxAge}, s-maxage=${ttlSeconds}, stale-while-revalidate=${swr}, stale-if-error=86400`
    );
  }

  /**
   * The answer of a cached route, for code that needs a part of it: one row of a board, one node of the map. Same
   * copy and same key as the route, so the work is done once for everybody and the part always matches the whole.
   *
   * A route turns a failed build into `{ error }`. A reader that joins that build must fail too: taken as a board
   * without rows, it would say "there is no such mission" about a real one.
   */
  public async readShared<T>(requestUrl: string, build: () => Promise<T>): Promise<T> {
    const value: any = await cache.getOrSet(`${this.baseUrl}${requestUrl}`, DEFAULT_CACHE_TTL_SECONDS * 1000, build);
    if (value?.error) throw new Error(String(value.error));
    return value;
  }

  /**
   * Cached GET route. The response is served through the two-tier CacheService
   * (in-process L1 + shared/durable Redis L2 with single-flight), so a restart
   * comes up warm and concurrent misses don't stampede Mongo — the exact failure
   * that took the site down. Keyed by req.originalUrl so each distinct URL (incl.
   * query/params) gets its own bucket.
   */
  public getJsonCache(
    requestUrl: string,
    f: FunctionExpress,
    ttlSeconds: number = DEFAULT_CACHE_TTL_SECONDS
  ): void {
    this.app.get(
      `${this.baseUrl}${requestUrl}`,
      async (req: Request, res: Response) => {
        try {
          const result: any = await cache.getOrSet(
            req.originalUrl,
            ttlSeconds * 1000,
            async () => f(req, res).catch((e) => this.fail(requestUrl, e))
          );
          this.setEdgeCacheHeaders(res, ttlSeconds);
          res.json(result);
        } catch (e: any) {
          res.json(this.fail(requestUrl, e, "cache error"));
        }
      }
    );
  }

  public getJson(
    requestUrl: string,
    f: FunctionExpress,
    ttlSeconds: number = DEFAULT_CACHE_TTL_SECONDS
  ): void {
    this.app.get(
      `${this.baseUrl}${requestUrl}`,
      async (req: Request, res: Response) => {
        try {
          const result: any = await cache.getOrSet(
            req.originalUrl,
            ttlSeconds * 1000,
            async () => f(req, res).catch((e) => this.fail(requestUrl, e))
          );
          this.setEdgeCacheHeaders(res, ttlSeconds);
          res.json(result);
        } catch (e: any) {
          res.json(this.fail(requestUrl, e, "cache error"));
        }
      }
    );
  }

  /**
   * UNCACHED GET, for routes whose whole point is to report live state.
   *
   * `getJson` looks uncached from the outside but is not: it still runs through
   * `cache.getOrSet` AND advertises `s-maxage`/`stale-if-error` to the edge, so
   * a health probe registered with it would keep answering "healthy" from a
   * cached value long after the process behind it stopped answering at all.
   * This variant skips CacheService and sends `no-store`, so a 200 here means
   * this process, right now.
   */
  public getJsonLive(requestUrl: string, f: FunctionExpress): void {
    this.app.get(
      `${this.baseUrl}${requestUrl}`,
      async (req: Request, res: Response) => {
        res.set("Cache-Control", "no-store, max-age=0");
        try {
          res.json(await f(req, res));
        } catch (e: any) {
          res.status(503).json(this.fail(requestUrl, e, "unhealthy"));
        }
      }
    );
  }

  /**
   * Like getJson, but for mutating GET endpoints (e.g. build_relics, which
   * triggers a real DB write on every call). Adds a stricter per-IP limiter
   * and, when ADMIN_SYNC_TOKEN is set, requires it via ?token= or
   * x-admin-token header - uncached, since a resync must always run live.
   */
  public getJsonProtected(requestUrl: string, f: FunctionExpress): void {
    const strictLimiter = rateLimit({
      windowMs: INBOUND_RATE_LIMIT.BUILD_RELICS_WINDOW_MS,
      limit: INBOUND_RATE_LIMIT.BUILD_RELICS_MAX_REQUESTS,
      standardHeaders: true,
      legacyHeaders: false,
      message: { error: "Too many sync requests, please try again later." },
    });
    const requireAdminToken = (req: Request, res: Response, next: NextFunction) => {
      const expected = process.env.ADMIN_SYNC_TOKEN;
      if (!expected) return next(); // not configured - limiter above is still enforced
      const provided = req.query.token || req.headers["x-admin-token"];
      if (provided !== expected) {
        res.status(403).json({ error: "Missing or invalid admin token" });
        return;
      }
      next();
    };
    this.app.get(
      `${this.baseUrl}${requestUrl}`,
      strictLimiter,
      requireAdminToken,
      async (req: Request, res: Response) => {
        const result: any = await f(req, res).catch((e) => {
          return this.fail(requestUrl, e);
        });
        res.json(result);
      }
    );
  }

  /**
   * Shared limiter for every authenticated route. A signed-in session does one
   * GET /me plus a debounced sync per edit burst, so this is generous — it only
   * exists so a runaway client can't hammer Mongo with unbounded writes.
   */
  private authLimiter = rateLimit({
    windowMs: INBOUND_RATE_LIMIT.AUTH_WINDOW_MS,
    limit: INBOUND_RATE_LIMIT.AUTH_MAX_REQUESTS,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many requests, please try again later." },
    // Bucket on the VERIFIED Firebase uid, not on req.ip. `trust proxy` is true
    // (the app sits behind a cloudflared tunnel), so req.ip is the left-most
    // X-Forwarded-For entry — fully client-supplied, and therefore a limit an
    // attacker can sidestep by rotating one header. The uid comes from a
    // signature-checked token, so it cannot be forged; this middleware runs
    // AFTER requireAuth so it is always populated.
    keyGenerator: (req: Request) => (req as AuthedRequest).user?.uid || "anonymous",
  });

  /**
   * Verifies the `Authorization: Bearer <firebase id token>` header and hangs
   * the resulting identity off `req.user`. 401s on anything unverifiable.
   */
  private requireAuth = async (req: Request, res: Response, next: NextFunction) => {
    // Stamp the private headers FIRST so they apply to the rejection responses
    // too. A cached 401/503 would be almost as bad as a cached payload: the
    // edge would pin "unauthorized" for every user until the entry expired.
    this.setPrivateHeaders(res);
    if (!firebaseAuth.isEnabled()) {
      res.status(503).json({ error: "auth disabled" });
      return;
    }
    const header = req.headers.authorization || "";
    const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
    if (!token) {
      res.status(401).json({ error: "unauthorized" });
      return;
    }
    try {
      (req as AuthedRequest).user = await firebaseAuth.verify(token);
      next();
    } catch (e: any) {
      res.status(401).json({ error: e?.message || "unauthorized" });
    }
  };

  /**
   * Per-user responses must NEVER touch the shared cache: getJson/getJsonCache
   * key `cache.getOrSet` on `req.originalUrl`, so two accounts hitting `/me`
   * would be served each other's vault. These wrappers bypass the cache
   * entirely and tell every intermediary (browser, Cloudflare) the same.
   */
  private setPrivateHeaders(res: Response): void {
    res.set("Cache-Control", "private, no-store, max-age=0");
    res.set("Vary", "Authorization");
  }

  /** Authenticated, UNCACHED GET. Handler receives `req.user`. */
  public getJsonAuth(requestUrl: string, f: FunctionExpressAuth): void {
    this.app.get(
      `${this.baseUrl}${requestUrl}`,
      this.requireAuth,
      this.authLimiter,
      async (req: Request, res: Response) => {
        this.setPrivateHeaders(res);
        const result: any = await f(req as AuthedRequest, res).catch((e) =>
          this.fail(requestUrl, e)
        );
        res.json(result);
      }
    );
  }

  /**
   * Authenticated, UNCACHED POST. Unlike `postJson` this always sends a
   * response (postJson's express-validator branch `return`s an object instead
   * of responding, hanging the request) — handlers validate their own body.
   */
  public postJsonAuth(requestUrl: string, f: FunctionExpressAuth): void {
    this.app.post(
      `${this.baseUrl}${requestUrl}`,
      this.requireAuth,
      this.authLimiter,
      async (req: Request, res: Response) => {
        this.setPrivateHeaders(res);
        const result: any = await f(req as AuthedRequest, res).catch((e) => {
          console.error("[auth route]", requestUrl, e?.message);
          return this.fail(requestUrl, e);
        });
        res.json(result);
      }
    );
  }

  /**
   * Authenticated, UNCACHED route of any verb, with real status codes: an
   * ApiError answers `{ error: { code, message } }` under its own status, where
   * the two wrappers above always answer 200.
   */
  public accountRoute(verb: "get" | "post" | "put" | "delete", requestUrl: string, f: FunctionExpressAuth): void {
    this.app[verb](
      `${this.baseUrl}${requestUrl}`,
      this.requireAuth,
      this.authLimiter,
      (req: Request, res: Response) => this.answer(requestUrl, res, () => f(req as AuthedRequest, res))
    );
  }

  /** The same for a visitor. Handlers bring their own limit. */
  public openRoute(verb: "get" | "post", requestUrl: string, f: FunctionExpressRes): void {
    this.app[verb](`${this.baseUrl}${requestUrl}`, (req: Request, res: Response) => {
      this.setPrivateHeaders(res);
      return this.answer(requestUrl, res, () => f(req, res));
    });
  }

  /** A handler that already wrote its own answer returns undefined. */
  private async answer(route: string, res: Response, run: () => Promise<any>): Promise<void> {
    try {
      const result = await run();
      if (!res.headersSent) res.json(result);
    } catch (e: any) {
      if (e instanceof ApiError) {
        res.status(e.status).json({ error: { code: e.code, message: e.message } });
        return;
      }
      reportError(e, route);
      res.status(500).json({ error: { code: "internal", message: "Something failed on our side. Try again in a minute." } });
    }
  }

  /**
   * A provider's server calling us. The handler checks the signature over the exact bytes and
   * answers the HTTP status; a failure is a 500, so that the provider sends the event again.
   */
  public postWebhook(
    requestUrl: string,
    f: (headers: Request["headers"], rawBody: string) => Promise<number>
  ): void {
    this.app.post(`${this.baseUrl}${requestUrl}`, async (req: Request, res: Response) => {
      res.set("Cache-Control", "no-store");
      const status = await f(req.headers, (req as any).rawBody ?? "").catch((e) => {
        reportError(e, requestUrl);
        return 500;
      });
      res.status(status).json({ ok: status < 300 });
    });
  }

  public get(requestUrl: string, f: any): void {
    this.app.get(
      `${this.baseUrl}${requestUrl}`,
      async (req: Request, res: Response) => {
        f(req, res).catch((e) => {
          res.status(404);
          res.end();
        });
      }
    );
  }

  public confirmPull(requestUrl: string, f: FunctionExpress): void {
    this.app.post(
      `${this.baseUrl}${requestUrl}`,
      async (req: Request, res: Response) => {
        res.json({ received: true });
        const result: any = await f(req);
      }
    );
  }

  public postJson(
    requestUrl: string,
    f: FunctionExpress,
    validation: ValidationChain[] = []
  ): void {
    this.app.post(
      `${this.baseUrl}${requestUrl}`,
      validation,
      async (req: Request, res: Response) => {
        const errors = validationResult(req);
        if (!errors.isEmpty()) return { error: errors.array() };
        const result: any = await f(req).catch((e) => {
          console.error(e);
          return this.fail(requestUrl, e);
        });
        res.json(result);
      }
    );
  }

  public postJsonRecaptcha(
    requestUrl: string,
    f: FunctionExpress,
    validation: ValidationChain[] = []
  ): void {
    this.app.post(
      `${this.baseUrl}${requestUrl}`,
      this.getRecaptchaMiddleWare(),
      async (req: Request, res: Response) => {
        if (!req["recaptcha"]?.["error"]) {
          const errors = validationResult(req);
          if (!errors.isEmpty()) return { error: errors.array() };
          const result: any = await f(req).catch((e) => {
            return this.fail(requestUrl, e);
          });
          res.json(result);
        } else {
          res.json({ error: "Bad recaptcha" });
        }
      }
    );
  }

  async start() {
    const server = http.createServer(this.app);
    server.listen(this.port, () => {
      console.log("Express server listening on port " + this.port);
    });
    server.on("error", function (e) {
      console.log(`Not connected to express ${e.message}`);
    });
  }
}

export default Express;

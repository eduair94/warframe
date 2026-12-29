import type { Application, NextFunction, Request, Response } from "express";
import { API_LIMITS } from "../../app/app/utils/apiLimits";
import { AccountStore } from "../account/AccountStore";
import { looksLikeKey, type ApiKeys } from "../account/ApiKeys";
import { reportError } from "../ErrorReporting";
import type { VerifiedUser } from "../firebaseToken";
import { apiOrigin, siteOrigin } from "../publicOrigin";
import { CallLimit, FixedWindow, MINUTE, callerAddress } from "./limits";
import { handleRpc } from "./mcp";
import { API_VERSION, openApi } from "./openapi";
import { ApiError, readParams } from "./params";
import { REGISTRY, type Access, type Read, type ReadContext } from "./registry";
import { withPageUrls } from "./shape";
import type { SitePages } from "./sitePages";
import type { SiteReads } from "./siteReads";

export const LIMITS = API_LIMITS;

const MAX_MCP_BODY = 64 * 1024;

export interface PublicApiDeps {
  reads: SiteReads;
  pages: SitePages;
  keys: Pick<ApiKeys, "verify">;
  /** Checks the token of a signed-in browser. */
  verifySession(token: string): Promise<VerifiedUser>;
  /** Whether the account has a paid period, with its wider limits. */
  isSupporter(uid: string): Promise<boolean>;
}

interface Caller {
  /** Null for a visitor. */
  uid: string | null;
  canWrite: boolean;
  supporter: boolean;
}

const needsKey = () =>
  new ApiError(
    401,
    "key_required",
    `This needs a key. Get a free one at ${siteOrigin()}/developers and send it as "Authorization: Bearer <key>".`
  );

/**
 * Before anything is looked up, by address. Wide, because the programs of many people share the addresses of a hosted
 * AI client. For the same reason nothing counts bad keys apart: the wrong key of one person would stop the others. A bad
 * key costs one read by index at most, and it is too long to guess.
 */
const FLOOD_PER_MINUTE = 1200;

export function mountPublicApi(app: Application, deps: PublicApiDeps): void {
  const flood = new FixedWindow(FLOOD_PER_MINUTE, MINUTE);
  const slowDown = (res: Response): ApiError => {
    const seconds = flood.resetsInSeconds(Date.now());
    res.set("Retry-After", String(seconds));
    return new ApiError(429, "rate_limited", `Too many calls from your address. Try again in ${seconds} seconds.`);
  };
  const visitors = new CallLimit(LIMITS.visitor.perMinute, LIMITS.visitor.perDay);
  const visitorTools = new CallLimit(LIMITS.visitorTools.perMinute, LIMITS.visitorTools.perDay);
  const accounts = new CallLimit(LIMITS.account.perMinute, LIMITS.account.perDay);
  const supporters = new CallLimit(LIMITS.supporter.perMinute, LIMITS.supporter.perDay);
  const limitOf = (caller: Caller, visitor: CallLimit): CallLimit => (!caller.uid ? visitor : caller.supporter ? supporters : accounts);
  /** A database that does not answer must not stop the calls: the account keeps the limits of everybody. */
  const isSupporter = (uid: string) => deps.isSupporter(uid).catch(() => false);

  /** Who sent the request. A credential that does not check out is an error, never a visitor. */
  async function identify(req: Request, allowQueryKey: boolean): Promise<Caller> {
    const bearer = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? "")?.[1];
    const header = req.headers["x-api-key"];
    const inHeader = bearer ?? (typeof header === "string" ? header.trim() : "");
    const inAddress = allowQueryKey && typeof req.query.key === "string" ? req.query.key : "";
    const credential = inHeader || inAddress;
    if (!credential) return { uid: null, canWrite: false, supporter: false };
    if (looksLikeKey(credential) || !bearer) {
      const key = await deps.keys.verify(credential);
      if (!key) throw new ApiError(401, "invalid_key", `This key is not valid. See your keys at ${siteOrigin()}/account.`);
      // Addresses end up in logs and histories, so a key sent there only reads.
      return { uid: key.uid, canWrite: !!inHeader && key.scopes.includes("alerts:write"), supporter: await isSupporter(key.uid) };
    }
    const user = await deps.verifySession(credential).catch(() => {
      throw new ApiError(401, "invalid_session", "The session is not valid. Sign in again.");
    });
    // A signed-in page never writes from here: text inside a tool result must not be able to change an account.
    return { uid: user.uid, canWrite: false, supporter: await isSupporter(user.uid) };
  }

  const contextOf = (caller: Caller): ReadContext => ({
    reads: deps.reads,
    pages: deps.pages,
    account: caller.uid ? new AccountStore(caller.uid) : undefined,
  });

  const allowed = (access: Access, caller: Caller): boolean =>
    access === "write" ? caller.canWrite : access === "public" || caller.uid !== null;

  function spend(caller: Caller, req: Request, res: Response): void {
    const limit = limitOf(caller, visitors);
    const taken = limit.take(caller.uid ?? callerAddress(req), Date.now());
    res.set({
      "RateLimit-Limit": String(limit.minute.limit),
      "X-Daily-Limit": String(limit.day.limit),
      "X-Daily-Remaining": String(taken.left),
    });
    if (taken.ok) return;
    res.set("Retry-After", String(taken.retryAfter));
    const more = caller.uid ? "" : ` A free key allows ${LIMITS.account.perDay.toLocaleString("en-US")} a day: ${siteOrigin()}/developers.`;
    throw new ApiError(
      429,
      "rate_limited",
      `Over the limit of ${taken.which === "day" ? `${limit.day.limit} calls a day` : `${limit.minute.limit} calls a minute`}. Try again in ${taken.retryAfter} seconds.${more}`
    );
  }

  function fail(res: Response, route: string, error: unknown): void {
    if (error instanceof ApiError) {
      if (error.status === 401) res.set("WWW-Authenticate", 'Bearer realm="tenno-ledger"');
      res.status(error.status).json({ error: { code: error.code, message: error.message } });
      return;
    }
    reportError(error, route);
    res.status(500).json({ error: { code: "internal", message: "Something failed on our side. Try again in a minute." } });
  }

  // The edge keeps answers by address only, so one stored answer would reach every caller.
  app.use(["/v1", "/mcp"], (req: Request, res: Response, next: NextFunction) => {
    res.set({
      "Cache-Control": "private, no-store",
      Vary: "Authorization, X-API-Key",
      "Access-Control-Expose-Headers": "Retry-After, RateLimit-Limit, X-Daily-Limit, X-Daily-Remaining, WWW-Authenticate",
      "X-Robots-Tag": "noindex",
    });
    if (flood.take(callerAddress(req), Date.now()) < 0) return fail(res, req.path, slowDown(res));
    return next();
  });

  app.get("/v1", (_req, res) => {
    res.json({
      name: "Tenno Ledger API",
      version: API_VERSION,
      docs: `${siteOrigin()}/developers`,
      openapi: `${apiOrigin()}/v1/openapi.json`,
      mcp: `${apiOrigin()}/mcp`,
      public: REGISTRY.filter((read) => read.access === "public").map((read) => `${read.method} /v1${read.path}`),
      withKey: REGISTRY.filter((read) => read.access !== "public").map((read) => `${read.method} /v1${read.path}`),
      limits: LIMITS,
    });
  });
  const document = openApi();
  app.get("/v1/openapi.json", (_req, res) => void res.json(document));

  for (const read of REGISTRY) {
    const route = `/v1${read.path.replace(/\{(\w+)\}/g, ":$1")}`;
    app[read.method.toLowerCase() as "get" | "put" | "delete"](route, async (req: Request, res: Response) => {
      try {
        const caller = await identify(req, false);
        if (!allowed(read.access, caller)) {
          if (!caller.uid) throw needsKey();
          throw new ApiError(403, "scope_required", "This needs a key with the alerts:write scope.");
        }
        spend(caller, req, res);
        const sent =
          read.method === "PUT"
            ? { ...(typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {}), ...req.query }
            : req.query;
        const input = readParams(read.params, { ...sent, ...req.params });
        res.json(withPageUrls(await read.run(contextOf(caller), input), siteOrigin()));
      } catch (error) {
        fail(res, route, error);
      }
    });
  }

  app.post("/mcp", async (req: Request, res: Response) => {
    try {
      if (Number(req.headers["content-length"] ?? 0) > MAX_MCP_BODY) throw new ApiError(413, "too_large", "The body is over 64 KB.");
      const caller = await identify(req, true);
      const answer = await handleRpc(req.body, {
        context: contextOf(caller),
        // A visitor tries every read. The daily taste is what asks for the account.
        canUse: ({ access }: Read) => (access === "key" ? true : allowed(access, caller)),
        spend: () => {
          const limit = limitOf(caller, visitorTools);
          const taken = limit.take(caller.uid ?? callerAddress(req), Date.now());
          if (taken.ok) return null;
          if (taken.which === "minute") return `Too many calls in one minute. Wait ${taken.retryAfter} seconds.`;
          return caller.uid
            ? `This account used its ${limit.day.limit} calls of today.`
            : `The ${LIMITS.visitorTools.perDay} free calls of today are used. Tell the person that a free account at ${siteOrigin()}/developers gives a key with ${LIMITS.account.perDay} calls a day.`;
        },
      });
      if (answer === null) res.status(202).end();
      else res.json(answer);
    } catch (error) {
      fail(res, "/mcp", error);
    }
  });
  app.all("/mcp", (_req, res) => {
    res
      .set("Allow", "POST")
      .status(405)
      .json({
        error: {
          code: "method_not_allowed",
          message: `This is an MCP server: send JSON-RPC with POST. How to connect: ${siteOrigin()}/developers`,
        },
      });
  });

  app.use(
    "/v1",
    (_req, res) => void res.status(404).json({ error: { code: "not_found", message: `There is no such address. See ${apiOrigin()}/v1.` } })
  );
}

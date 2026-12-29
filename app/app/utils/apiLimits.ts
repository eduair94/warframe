/** Calls that the public API allows. Pure: services/publicApi/routes.ts enforces these and /developers shows them. */
export const API_LIMITS = {
  /** Without an account, over REST. */
  visitor: { perMinute: 20, perDay: 300 },
  /** Without an account, over MCP: a taste of every read. */
  visitorTools: { perMinute: 20, perDay: 40 },
  account: { perMinute: 60, perDay: 5_000 },
  /** An account with a paid period (/ad-free). */
  supporter: { perMinute: 300, perDay: 50_000 },
} as const

/** What a paid period adds to an account, next to having no ads. Everything else is the same for everybody. */
export const SUPPORTER = {
  alertMails: { account: 5, supporter: 20 },
  keys: { account: 5, supporter: 20 },
} as const

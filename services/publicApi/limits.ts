import type { IncomingHttpHeaders } from "http";

/** Counts calls per caller in fixed windows, in memory: the API is one process, and a restart may forgive a day. */
export class FixedWindow {
  private counts = new Map<string, number>();
  private window = -1;

  constructor(
    readonly limit: number,
    private readonly windowMs: number
  ) {}

  private at(now: number): void {
    const window = Math.floor(now / this.windowMs);
    if (window !== this.window) {
      this.counts.clear();
      this.window = window;
    }
  }

  /** What `key` has left after `cost` more calls, or -1 when they do not fit. A refused call is not counted. */
  take(key: string, now: number, cost = 1): number {
    this.at(now);
    const used = this.counts.get(key) ?? 0;
    if (used + cost > this.limit) return -1;
    this.counts.set(key, used + cost);
    return this.limit - used - cost;
  }

  left(key: string, now: number): number {
    this.at(now);
    return this.limit - (this.counts.get(key) ?? 0);
  }

  resetsInSeconds(now: number): number {
    return Math.ceil((this.windowMs - (now % this.windowMs)) / 1000);
  }
}

export const MINUTE = 60_000;
export const DAY = 24 * 60 * MINUTE;

/** The two limits of a kind of caller. */
export class CallLimit {
  readonly minute: FixedWindow;
  readonly day: FixedWindow;

  constructor(perMinute: number, perDay: number) {
    this.minute = new FixedWindow(perMinute, MINUTE);
    this.day = new FixedWindow(perDay, DAY);
  }

  take(key: string, now: number): { ok: boolean; left: number; retryAfter: number; which: "minute" | "day" } {
    // The minute goes first: a burst that is refused does not use up the day.
    if (this.minute.take(key, now) < 0)
      return { ok: false, left: this.day.left(key, now), retryAfter: this.minute.resetsInSeconds(now), which: "minute" };
    const left = this.day.take(key, now);
    if (left < 0) return { ok: false, left: 0, retryAfter: this.day.resetsInSeconds(now), which: "day" };
    return { ok: true, left, retryAfter: 0, which: "minute" };
  }
}

/**
 * Who is calling, for the limits of a caller without an account. Cloudflare sets CF-Connecting-IP itself;
 * X-Forwarded-For (what `req.ip` reads here) starts with whatever the caller wrote. An IPv6 home owns a whole /64.
 */
export function callerAddress(req: { headers: IncomingHttpHeaders; socket: { remoteAddress?: string } }): string {
  const header = req.headers["cf-connecting-ip"];
  const ip = (typeof header === "string" && header.trim()) || req.socket.remoteAddress || "unknown";
  if (!ip.includes(":") || ip.startsWith("::ffff:")) return ip.slice(0, 64);
  const [head, tail] = ip.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return `${groups
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ""))
    .join(":")}::/64`;
}

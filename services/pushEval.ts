/**
 * Pure threshold-evaluation core for Web Push alerts (Spec B). No I/O — imported
 * by both the runtime service (PushAlertService) and the unit tests
 * (push-eval.test.ts), so it must stay free of DB / web-push / env imports.
 *
 * Semantics match the existing client-side `checkAlerts` (services/portfolio.ts):
 *   below  -> sell <= below
 *   above  -> sell >= above
 *   atl    -> pctFromAtl <= NEAR_ATL_PCT
 * with a per-direction `notified*` flag so each arming fires once. Unlike the
 * client (which only re-arms when the user edits the threshold), the background
 * evaluator adds HYSTERESIS: once the price moves back to the non-triggering
 * side, the flag resets so the alert can fire again on the next crossing —
 * otherwise a background "tell me when it drops below X" would fire only once
 * ever. `mergeAlerts` additionally re-arms when the user changes a threshold.
 */
import { buildPushMessage, type PushKind } from "./pushMessages";
import { sanitizeLocale } from "./userValidate";

export const NEAR_ATL_PCT = 3;

export interface StoredAlert {
  url_name: string;
  item_name: string;
  below: number | null;
  above: number | null;
  atl: boolean;
  notifiedBelow: boolean;
  notifiedAbove: boolean;
  notifiedAtl: boolean;
}

/** What the client sends on subscribe/sync (no notified flags — server owns those). */
export interface IncomingAlert {
  url_name: string;
  item_name: string;
  below?: number | null;
  above?: number | null;
  atl?: boolean;
}

export interface PriceInfo {
  sell?: number | null;
  pctFromAtl?: number | null;
  atl?: number | null;
  /** For the weekly summary (services/alerts/weekly.ts). */
  volume?: number | null;
  change7d?: number | null;
}
export type PriceMap = Record<string, PriceInfo>;

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag: string;
}

export interface EvalResult {
  pushes: PushPayload[];
  /** true if any notified flag flipped (fire or re-arm) — the doc must be persisted */
  changed: boolean;
  /** the alerts with updated notified flags (a fresh copy; inputs are not mutated) */
  alerts: StoredAlert[];
}

// Mirror marketDestination in app/app/utils/marketWatch.ts. Only sets and
// relics have a detail route. Search matches the English name in every locale.
function pushDestination(alert: StoredAlert, prefix: string): string {
  const slug = alert.url_name;
  if (/^[a-z0-9_-]+_set$/.test(slug)) return `${prefix}/set/${slug}`;
  if (/^[a-z0-9_-]+_relic$/.test(slug)) return `${prefix}/relic/${slug}`;
  return `${prefix || "/"}?${new URLSearchParams({ q: alert.item_name })}`;
}

/** One alert that just became true. */
export interface Crossing {
  kind: PushKind;
  alert: StoredAlert;
  /** sell price now (below/above) */
  price: number | null;
  /** the person's threshold (below/above) */
  target: number | null;
  /** the all-time-low price, if known (atl) */
  atl: number | null;
}

/**
 * Compares alerts with the latest prices: which ones became true, and their updated state. The browser push and the
 * account channels (services/alerts) both use this. Does not mutate `alerts`.
 */
export function findCrossings(
  alerts: StoredAlert[],
  priceMap: PriceMap
): { crossings: Crossing[]; changed: boolean; alerts: StoredAlert[] } {
  const next = alerts.map((a) => ({ ...a }));
  const crossings: Crossing[] = [];
  let changed = false;

  for (const a of next) {
    const p = priceMap[a.url_name];
    if (!p) continue;
    const sell = typeof p.sell === "number" ? p.sell : null;

    // --- below ---
    if (a.below != null && sell != null) {
      if (sell <= a.below && !a.notifiedBelow) {
        crossings.push({ kind: "below", alert: a, price: sell, target: a.below, atl: null });
        a.notifiedBelow = true;
        changed = true;
      } else if (sell > a.below && a.notifiedBelow) {
        a.notifiedBelow = false; // re-arm on hysteresis
        changed = true;
      }
    }

    // --- above ---
    if (a.above != null && sell != null) {
      if (sell >= a.above && !a.notifiedAbove) {
        crossings.push({ kind: "above", alert: a, price: sell, target: a.above, atl: null });
        a.notifiedAbove = true;
        changed = true;
      } else if (sell < a.above && a.notifiedAbove) {
        a.notifiedAbove = false;
        changed = true;
      }
    }

    // --- all-time low ---
    if (a.atl && typeof p.pctFromAtl === "number") {
      if (p.pctFromAtl <= NEAR_ATL_PCT && !a.notifiedAtl) {
        crossings.push({ kind: "atl", alert: a, price: sell, target: null, atl: typeof p.atl === "number" ? Math.round(p.atl) : null });
        a.notifiedAtl = true;
        changed = true;
      } else if (p.pctFromAtl > NEAR_ATL_PCT && a.notifiedAtl) {
        a.notifiedAtl = false;
        changed = true;
      }
    }
  }

  return { crossings, changed, alerts: next };
}

/** The text of a crossing and the path of the page about its item, in the person's language. */
export function describeCrossing(
  { kind, alert, price, target, atl }: Crossing,
  locale = "en"
): { title: string; body: string; url: string } {
  // Nuxt prefixes every language except English. Accept region codes like
  // pt-BR while retaining the two distinct Chinese scripts (zh-hans/zh-hant).
  const language = sanitizeLocale((locale || "en").replace(/-[a-z]{2}$/i, ""));
  const prefix = language === "en" ? "" : `/${language}`;
  const message = buildPushMessage(kind, { item: alert.item_name, price: price ?? undefined, target: target ?? undefined, atl }, language);
  return { ...message, url: pushDestination(alert, prefix) };
}

/**
 * Evaluate one subscription's alerts against the latest prices. Returns the
 * notifications to send plus the updated alert state. Does not mutate `alerts`.
 */
export function evaluateSubscription(alerts: StoredAlert[], priceMap: PriceMap, locale = "en"): EvalResult {
  const { crossings, changed, alerts: next } = findCrossings(alerts, priceMap);
  return {
    pushes: crossings.map((crossing) => ({ ...describeCrossing(crossing, locale), tag: `${crossing.alert.url_name}-${crossing.kind}` })),
    changed,
    alerts: next,
  };
}

/**
 * Merge an incoming alert list (from the client) with the stored one, preserving
 * `notified*` flags for alerts whose thresholds are UNCHANGED and resetting them
 * (re-arming) for new or edited thresholds. Drops alerts no longer in `incoming`.
 */
export function mergeAlerts(existing: StoredAlert[], incoming: IncomingAlert[]): StoredAlert[] {
  const byUrl = new Map(existing.map((a) => [a.url_name, a]));
  return incoming.map((inc) => {
    const below = inc.below ?? null;
    const above = inc.above ?? null;
    const atl = !!inc.atl;
    const prev = byUrl.get(inc.url_name);
    return {
      url_name: inc.url_name,
      item_name: inc.item_name,
      below,
      above,
      atl,
      notifiedBelow: prev && prev.below === below ? prev.notifiedBelow : false,
      notifiedAbove: prev && prev.above === above ? prev.notifiedAbove : false,
      notifiedAtl: prev && prev.atl === atl ? prev.notifiedAtl : false,
    };
  });
}

/** Keep only alerts that actually arm something (used to prune empty rows). */
export function hasAnyCondition(a: IncomingAlert): boolean {
  return a.below != null || a.above != null || !!a.atl;
}

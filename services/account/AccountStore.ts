import { COLLECTIONS } from "../../constants";
import { collection } from "../collection";
import { ApiError } from "../publicApi/params";
import { USER_LIMITS, type UserDoc, type WatchlistEntry } from "../userTypes";
import { slug as cleanSlug } from "../userValidate";

/**
 * The part of an account that programs read and change with an API key: price alerts and the vault. It edits one entry
 * of the watchlist in place, so it cannot undo what a browser saved in another section at the same time.
 */
export interface AccountAlert {
  url_name: string;
  item_name: string;
  below: number | null;
  above: number | null;
  nearLowest: boolean;
}

export interface AccountReads {
  alerts(): Promise<AccountAlert[]>;
  vault(): Promise<{ url_name: string; item_name: string; qty: number; cost?: number | null }[]>;
  setAlert(alert: AccountAlert): Promise<void>;
  /** False when that item had no alert. */
  deleteAlert(slug: string): Promise<boolean>;
}

/** `apiEdits`: when a program last changed each entry. `saveSection` uses it to keep them from a page opened before. */
export type StoredUser = UserDoc & { apiEdits?: Record<string, string> };

const users = () => collection<StoredUser>(COLLECTIONS.USERS);

export const hasAlert = (entry: Pick<WatchlistEntry, "alertBelow" | "alertAbove" | "alertAtl">): boolean =>
  entry.alertBelow != null || entry.alertAbove != null || !!entry.alertAtl;

export const toAlert = (entry: WatchlistEntry): AccountAlert => ({
  url_name: entry.url_name,
  item_name: entry.item_name,
  below: entry.alertBelow ?? null,
  above: entry.alertAbove ?? null,
  nearLowest: !!entry.alertAtl,
});

export class AccountStore implements AccountReads {
  constructor(private readonly uid: string) {}

  private async watchlist(): Promise<Record<string, WatchlistEntry>> {
    const doc = await users().findOne({ uid: this.uid }, { projection: { "data.watchlist": 1 } });
    return doc?.data?.watchlist ?? {};
  }

  async alerts(): Promise<AccountAlert[]> {
    return Object.values(await this.watchlist())
      .filter(hasAlert)
      .map(toAlert);
  }

  async vault() {
    const doc = await users().findOne({ uid: this.uid }, { projection: { "data.vault": 1 } });
    return Object.values(doc?.data?.vault ?? {}).filter((entry) => entry.qty > 0);
  }

  async setAlert(alert: AccountAlert): Promise<void> {
    const slug = cleanSlug(alert.url_name);
    if (!slug) throw new ApiError(400, "bad_request", "That item cannot have an alert.");
    const list = await this.watchlist();
    if (!list[slug] && Object.keys(list).length >= USER_LIMITS.WATCHLIST)
      throw new ApiError(409, "limit", `The watchlist is full (${USER_LIMITS.WATCHLIST} items).`);
    const now = new Date().toISOString();
    const entry: WatchlistEntry = {
      addedAt: now,
      ownedQty: 0,
      ...list[slug],
      url_name: slug,
      item_name: alert.item_name,
      updatedAt: now,
      alertBelow: alert.below,
      alertAbove: alert.above,
      alertAtl: alert.nearLowest,
      notifiedBelow: false,
      notifiedAbove: false,
      notifiedAtl: false,
    };
    await this.save(slug, entry, now);
  }

  async deleteAlert(raw: string): Promise<boolean> {
    const slug = cleanSlug(raw);
    const entry = slug ? (await this.watchlist())[slug] : undefined;
    if (!entry || !hasAlert(entry)) return false;
    const now = new Date().toISOString();
    await this.save(slug, { ...entry, alertBelow: null, alertAbove: null, alertAtl: false, updatedAt: now }, now);
    return true;
  }

  private async save(slug: string, entry: WatchlistEntry, now: string): Promise<void> {
    const { matchedCount } = await users().updateOne(
      { uid: this.uid },
      { $set: { [`data.watchlist.${slug}`]: entry, "data.updatedAt": now, [`apiEdits.${slug}`]: now } as any }
    );
    if (!matchedCount) throw new ApiError(404, "not_found", "This account has no saved data yet. Open the site signed in once.");
  }
}

/**
 * The watchlist to store when a browser sends its copy. A program may have changed entries after the browser last read
 * them (`base`): those stay as the program left them. Without `base` the copy of the browser replaces everything.
 */
export function keepApiEdits(
  incoming: Record<string, WatchlistEntry>,
  stored: Record<string, WatchlistEntry> | undefined,
  apiEdits: Record<string, string> | undefined,
  base: string | undefined
): { value: Record<string, WatchlistEntry>; kept: Record<string, WatchlistEntry> } {
  const seen = Date.parse(base ?? "");
  const kept: Record<string, WatchlistEntry> = {};
  if (Number.isFinite(seen)) {
    for (const [slug, at] of Object.entries(apiEdits ?? {})) {
      const entry = stored?.[slug];
      if (!entry || Date.parse(at) <= seen) continue;
      // The person changed the same alert on the page after the program did.
      if (incoming[slug] && Date.parse(incoming[slug].updatedAt ?? "") > Date.parse(at)) continue;
      kept[slug] = entry;
    }
  }
  return { value: { ...incoming, ...kept }, kept };
}

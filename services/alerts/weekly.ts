import { COLLECTIONS } from "../../constants";
import type { StoredUser } from "../account/AccountStore";
import { randomText } from "../account/ApiKeys";
import { collection } from "../collection";
import { sanitizeLocale } from "../userValidate";
import { channelDocs, sendingTo } from "./channels";
import { storeEvent, type AlertEvent } from "./events";
import { wordsFor } from "./messages";

/** What the summary needs of one row of /market_analytics. */
export interface WeekPrice {
  sell?: number | null;
  volume?: number | null;
  change7d?: number | null;
}
export type WeekPrices = Record<string, WeekPrice>;

interface Held {
  url_name: string;
  item_name: string;
  qty: number;
}

export interface WeekSummary {
  /** Platinum of the vault at the lowest asks of now. The change is of the items whose price a week ago is known. */
  vault: { value: number; change: number | null } | null;
  moves: { name: string; price: number; change: number }[];
}

const WEEK_MS = 7 * 24 * 60 * 60_000;
const MOVES = 5;
/** Smaller moves, and those of items that hardly trade, are noise. */
const MIN_MOVE = 5;
const MIN_VOLUME = 10;

type Priced = WeekPrice & { sell: number };
const priced = (price: WeekPrice | undefined): price is Priced => !!price && Number(price.sell) > 0;
const compared = (price: Priced): price is Priced & { change7d: number } => typeof price.change7d === "number" && price.change7d > -100;

/** What a week did to the things of one person. Null when there is nothing to tell. */
export function summarizeWeek(vault: Held[], watched: Pick<Held, "url_name" | "item_name">[], prices: WeekPrices): WeekSummary | null {
  let value = 0;
  let now = 0;
  let before = 0;
  for (const { url_name, qty } of vault) {
    const price = prices[url_name];
    if (!priced(price) || !(qty > 0)) continue;
    value += price.sell * qty;
    if (!compared(price)) continue;
    now += price.sell * qty;
    before += (price.sell / (1 + price.change7d / 100)) * qty;
  }
  const names = new Map([...vault, ...watched].map((item) => [item.url_name, item.item_name]));
  const moves = [...names]
    .flatMap(([slug, name]) => {
      const price = prices[slug];
      if (!priced(price) || !compared(price) || Number(price.volume) < MIN_VOLUME || Math.abs(price.change7d) < MIN_MOVE) return [];
      return [{ name, price: price.sell, change: price.change7d }];
    })
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change))
    .slice(0, MOVES);
  if (!value && !moves.length) return null;
  return { vault: value ? { value: Math.round(value), change: before ? (now / before - 1) * 100 : null } : null, moves };
}

const percent = (change: number, locale: string): string =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: 0, signDisplay: "exceptZero" }).format(change) + "%";

export function weekText(week: WeekSummary, language: string): { title: string; body: string } {
  const words = wordsFor(language);
  const lines = week.moves.map(({ name, price, change }) => `${name}: ${price}p (${percent(change, language)})`);
  if (week.vault) {
    const { value, change } = week.vault;
    lines.unshift(`${words.weekVault}: ${value.toLocaleString(language)}p${change === null ? "" : ` (${percent(change, language)})`}`);
  }
  return { title: words.weekTitle, body: lines.join("\n") };
}

/**
 * The weekly summary of the accounts that support the site: one event a week in the same queue as the alerts, so it
 * reaches every channel they turned on. It starts from the payers, who are few, and never walks all the accounts.
 */
export async function sendWeekly(payers: string[], prices: () => Promise<WeekPrices | null>, now: Date): Promise<number> {
  if (!payers.length) return 0;
  const due = await channelDocs()
    .find({ uid: { $in: payers }, weekly: { $ne: false }, $or: [{ weeklyAt: { $exists: false } }, { weeklyAt: { $lte: now } }] })
    .toArray();
  const ready = due.filter((doc) => sendingTo(doc).length || doc.rss);
  if (!ready.length) return 0;
  const week = await prices();
  if (!week) return 0;
  let sent = 0;
  for (const doc of ready) {
    const user = await collection<StoredUser>(COLLECTIONS.USERS).findOne(
      { uid: doc.uid },
      { projection: { "data.vault": 1, "data.watchlist": 1 } }
    );
    const vault = Object.values(user?.data?.vault ?? {}).filter((entry) => entry.qty > 0);
    const summary = summarizeWeek(vault, Object.values(user?.data?.watchlist ?? {}), week);
    // Nothing to tell yet: look again tomorrow, the list may have its first item by then.
    const next = new Date(now.getTime() + (summary ? WEEK_MS : WEEK_MS / 7));
    if (summary) {
      const language = sanitizeLocale(doc.locale);
      const event: AlertEvent = {
        id: `evt_${randomText(20)}`,
        // The date it was due: a pass that is repeated after a crash writes the same event.
        dedupeKey: `${doc.uid}:weekly:${doc.weeklyAt?.getTime() ?? "first"}`,
        uid: doc.uid,
        at: now,
        kind: "weekly",
        slug: "",
        name: wordsFor(language).weekTitle,
        price: null,
        target: null,
        ...weekText(summary, language),
        path: `${language === "en" ? "" : `/${language}`}/vault`,
        deliveries: sendingTo(doc).map((channel) => ({ channel, state: "pending", tries: 0, nextAt: now, error: null })),
      };
      await storeEvent(event);
      sent++;
    }
    await channelDocs().updateOne({ uid: doc.uid }, { $set: { weeklyAt: next } });
  }
  return sent;
}

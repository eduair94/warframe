import { COLLECTIONS } from "../../constants";
import { randomText } from "../account/ApiKeys";
import { collection } from "../collection";
import { describeCrossing, type Crossing } from "../pushEval";
import type { SendingChannel } from "./channels";

/** One alert that fired. It is the history in the account, the RSS feed and the queue of deliveries. */
export interface AlertEvent {
  id: string;
  /** The same crossing seen twice (a pass that is repeated after a crash) is one event. */
  dedupeKey: string;
  uid: string;
  at: Date;
  kind: Crossing["kind"];
  slug: string;
  name: string;
  price: number | null;
  target: number | null;
  title: string;
  body: string;
  /** The page of the item on the site, with the language prefix. */
  path: string;
  deliveries: Delivery[];
}

export interface Delivery {
  channel: SendingChannel;
  state: "pending" | "sent" | "failed" | "skipped";
  tries: number;
  nextAt: Date | null;
  error: string | null;
}

export const EVENT_DAYS = 30;
/** Minutes to wait after each failed try. The number of entries is the number of retries. */
const RETRY_MINUTES: Record<SendingChannel, number[]> = {
  email: [5, 60],
  webhook: [1, 5, 30, 120, 360],
  discord: [1, 5, 30, 120, 360],
  telegram: [1, 5, 30, 120, 360],
};
/** While a delivery runs, no other pass takes it. After a crash it is free again. */
const LEASE_MS = 5 * 60_000;

export const alertEvents = () => collection<AlertEvent>(COLLECTIONS.ALERT_EVENTS);

export function eventFrom(uid: string, rev: number, crossing: Crossing, channels: SendingChannel[], locale: string, now: Date): AlertEvent {
  const { title, body, url } = describeCrossing(crossing, locale);
  return {
    id: `evt_${randomText(20)}`,
    dedupeKey: `${uid}:${crossing.alert.url_name}:${crossing.kind}:${rev}`,
    uid,
    at: now,
    kind: crossing.kind,
    slug: crossing.alert.url_name,
    name: crossing.alert.item_name,
    price: crossing.price,
    target: crossing.target,
    title,
    body,
    path: url,
    deliveries: channels.map((channel) => ({ channel, state: "pending", tries: 0, nextAt: now, error: null })),
  };
}

/** Writes the event unless it is already there. */
export async function storeEvent(event: AlertEvent): Promise<void> {
  await alertEvents().updateOne({ dedupeKey: event.dedupeKey }, { $setOnInsert: event as any }, { upsert: true });
}

export interface Claimed {
  event: AlertEvent;
  delivery: Delivery;
}

/** Events sent in one pass, in total and for one account: the queue of one must not fill the pass of everybody. */
const PER_PASS = 200;
const PER_ACCOUNT = 50;

/** The deliveries that are due, marked so that nobody else sends them. */
export async function claimDue(now: Date): Promise<Claimed[]> {
  const due = await alertEvents()
    .find({ deliveries: { $elemMatch: { state: "pending", nextAt: { $lte: now } } } })
    .sort({ at: 1 })
    .limit(PER_PASS * 5)
    .toArray();
  const taken = new Map<string, number>();
  const turn = due.filter(({ uid }) => {
    taken.set(uid, (taken.get(uid) ?? 0) + 1);
    return taken.get(uid)! <= PER_ACCOUNT;
  });
  const claimed: Claimed[] = [];
  for (const event of turn.slice(0, PER_PASS)) {
    for (const delivery of event.deliveries) {
      if (delivery.state !== "pending" || !delivery.nextAt || delivery.nextAt > now) continue;
      const { modifiedCount } = await alertEvents().updateOne(
        { id: event.id, deliveries: { $elemMatch: { channel: delivery.channel, state: "pending", nextAt: delivery.nextAt } } },
        { $set: { "deliveries.$.nextAt": new Date(now.getTime() + LEASE_MS) }, $inc: { "deliveries.$.tries": 1 } }
      );
      if (modifiedCount) claimed.push({ event, delivery: { ...delivery, tries: delivery.tries + 1 } });
    }
  }
  return claimed;
}

export type Outcome = { state: "sent" } | { state: "skipped"; error: string } | { state: "failed"; error: string; final?: boolean };

/** What a delivery becomes after a try. */
export function afterTry(
  { channel, tries }: Pick<Delivery, "channel" | "tries">,
  outcome: Outcome,
  now: Date
): Pick<Delivery, "state" | "nextAt" | "error"> {
  if (outcome.state === "sent") return { state: "sent", nextAt: null, error: null };
  const wait = RETRY_MINUTES[channel][tries - 1];
  if (outcome.state === "failed" && !outcome.final && wait !== undefined)
    return { state: "pending", nextAt: new Date(now.getTime() + wait * 60_000), error: outcome.error };
  return { state: outcome.state, nextAt: null, error: outcome.error };
}

/** Writes what a try gave. Answers when the next one is, if there is one. */
export async function settle({ event, delivery }: Claimed, outcome: Outcome, now: Date): Promise<Date | null> {
  const { state, nextAt, error } = afterTry(delivery, outcome, now);
  await alertEvents().updateOne(
    { id: event.id, "deliveries.channel": delivery.channel },
    { $set: { "deliveries.$.state": state, "deliveries.$.nextAt": nextAt, "deliveries.$.error": error } }
  );
  return nextAt;
}

/** Gives a claimed delivery back without having tried it. */
export async function postpone({ event, delivery }: Claimed, nextAt: Date): Promise<void> {
  await alertEvents().updateOne(
    { id: event.id, "deliveries.channel": delivery.channel },
    { $set: { "deliveries.$.nextAt": nextAt }, $inc: { "deliveries.$.tries": -1 } }
  );
}

export async function recentEvents(uid: string, limit = 50): Promise<AlertEvent[]> {
  return alertEvents().find({ uid }).sort({ at: -1 }).limit(limit).toArray();
}

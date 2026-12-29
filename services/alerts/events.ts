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
  kind: Crossing["kind"] | "weekly";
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

/** The ones that send an event at a time. A mail carries every alert of the account. */
const ONE_BY_ONE: SendingChannel[] = ["webhook", "discord", "telegram"];
/** Events sent one by one in a pass, in total and for one account. */
const PER_PASS = 200;
const PER_ACCOUNT = 50;

/** One of each account, then a second one of each, and so on: a long queue of one must not hold the alert of another. */
export function takeTurns<T>(queues: T[][], limit: number): T[] {
  const taken: T[] = [];
  const longest = Math.max(0, ...queues.map((queue) => queue.length));
  for (let round = 0; round < longest; round++)
    for (const queue of queues) {
      if (taken.length === limit) return taken;
      if (round < queue.length) taken.push(queue[round]);
    }
  return taken;
}

const dueOn = (channels: SendingChannel[], now: Date) => ({
  deliveries: { $elemMatch: { channel: { $in: channels }, state: "pending" as const, nextAt: { $lte: now } } },
});

/** The ids of the events due on these channels, by account. First the accounts that wait since the longest time. */
async function dueQueues(channels: SendingChannel[], now: Date): Promise<string[][]> {
  const queues = await alertEvents()
    .aggregate<{ ids: string[] }>([
      { $match: dueOn(channels, now) },
      // What is not pending has no `nextAt`, and $min leaves it out.
      { $project: { _id: 0, id: 1, uid: 1, at: 1, nextAt: { $min: "$deliveries.nextAt" } } },
      { $sort: { at: 1 } },
      { $group: { _id: "$uid", ids: { $push: "$id" }, since: { $min: "$nextAt" } } },
      { $sort: { since: 1 } },
      { $limit: PER_PASS },
    ])
    .toArray();
  return queues.map((queue) => queue.ids);
}

async function eventsOf(ids: string[]): Promise<AlertEvent[]> {
  const found = await alertEvents()
    .find({ id: { $in: ids } })
    .toArray();
  const events = new Map(found.map((event) => [event.id, event]));
  return ids.flatMap((id) => events.get(id) ?? []);
}

/** The deliveries that are due, marked so that nobody else sends them. */
export async function claimDue(now: Date): Promise<Claimed[]> {
  const claim = { $set: { "deliveries.$.nextAt": new Date(now.getTime() + LEASE_MS) }, $inc: { "deliveries.$.tries": 1 } };
  const claimed: Claimed[] = [];
  const add = (event: AlertEvent, delivery: Delivery) => claimed.push({ event, delivery: { ...delivery, tries: delivery.tries + 1 } });

  const queues = (await dueQueues(ONE_BY_ONE, now)).map((ids) => ids.slice(0, PER_ACCOUNT));
  for (const event of await eventsOf(takeTurns(queues, PER_PASS))) {
    for (const delivery of event.deliveries) {
      if (delivery.channel === "email" || delivery.state !== "pending" || !delivery.nextAt || delivery.nextAt > now) continue;
      const { modifiedCount } = await alertEvents().updateOne(
        { id: event.id, deliveries: { $elemMatch: { channel: delivery.channel, state: "pending", nextAt: delivery.nextAt } } },
        claim
      );
      if (modifiedCount) add(event, delivery);
    }
  }

  // All of an account together, or they go out as many mails, and what is over the mails of a day is not sent.
  const mails = await eventsOf((await dueQueues(["email"], now)).flat());
  if (mails.length) await alertEvents().updateMany({ id: { $in: mails.map((event) => event.id) }, ...dueOn(["email"], now) }, claim);
  for (const event of mails)
    add(
      event,
      event.deliveries.find((one) => one.channel === "email")!
    );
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

import { COLLECTIONS } from "../../constants";
import { hasAlert, toAlert, type StoredUser } from "../account/AccountStore";
import { randomText } from "../account/ApiKeys";
import { collection } from "../collection";
import { reportError } from "../ErrorReporting";
import { ApiError, badRequest, notFound } from "../publicApi/params";
import { CallLimit } from "../publicApi/limits";
import { findCrossings, mergeAlerts, type PriceMap } from "../pushEval";
import { channelDocs, healthAfter, saveHealth, sendingTo, type ChannelsDoc, type SendingChannel } from "./channels";
import { alertEvents, claimDue, eventFrom, postpone, settle, storeEvent, type Claimed } from "./events";
import { wordsFor } from "./messages";
import { DAILY_LIMIT, sendAlertMail, sendDiscord, sendTelegram, sendWebhook, type AlertView, type Sent } from "./senders";
import { sendWeekly, type WeekPrices } from "./weekly";

/** Accounts read from the database at a time. */
const BATCH = 200;
/** Accounts whose deliveries run at the same time: a slow webhook must not hold the others. */
const PARALLEL = 8;
/** What the targets of one account may take in a pass. What is left goes in the next one. */
const ACCOUNT_MS = 30_000;
/** After a failure, the other alerts for that target wait for its next try, but no longer than this. */
const MAX_WAIT_MS = 30 * 60_000;
/** How often to look for weekly summaries that are due. */
const WEEKLY_CHECK_MS = 60 * 60_000;
/** A summary that found no mails left today: when to try again, and for how long. */
const WEEKLY_RETRY_MS = 6 * 60 * 60_000;
const WEEKLY_PATIENCE_MS = 5 * 24 * 60 * 60_000;

/** The accounts with a paid period (services/AdFreeService). */
export interface Supporters {
  isActive(uid: string): Promise<boolean>;
  activeAccounts(): Promise<string[]>;
}

/**
 * Compares the watchlist of every account that has a channel with the prices of now, and sends what crossed. Accounts
 * without a channel cost nothing. It runs in the API process, next to the browser push.
 */
export class AlertDispatcher {
  private detecting = false;
  private delivering = false;
  private tests = new CallLimit(3, 20);

  private weeklyCheckedAt = 0;

  constructor(
    private readonly prices: () => Promise<(PriceMap & WeekPrices) | null>,
    private readonly supporters: Supporters
  ) {}

  start(everyMs: number): void {
    const run = () => void this.runOnce().catch((error) => reportError(error, "alerts"));
    // After the push loop and the warmer: the prices are ready by then.
    setTimeout(run, 15_000).unref();
    setInterval(run, everyMs).unref();
  }

  /** Neither half is joined by a second one of itself. Slow targets delay deliveries, never the look at the prices. */
  async runOnce(now = new Date()): Promise<void> {
    if (!this.detecting) {
      this.detecting = true;
      try {
        await this.detect(now);
        if (now.getTime() - this.weeklyCheckedAt >= WEEKLY_CHECK_MS) {
          this.weeklyCheckedAt = now.getTime();
          await sendWeekly(await this.supporters.activeAccounts(), this.prices, now);
        }
      } finally {
        this.detecting = false;
      }
    }
    if (this.delivering) return;
    this.delivering = true;
    try {
      await this.deliver(now);
    } finally {
      this.delivering = false;
    }
  }

  private async detect(now: Date): Promise<void> {
    if (!(await channelDocs().findOne({}, { projection: { uid: 1 } }))) return;
    const prices = await this.prices();
    if (!prices) return;
    const cursor = channelDocs().find({}).batchSize(BATCH);
    let batch: ChannelsDoc[] = [];
    for await (const doc of cursor) {
      batch.push(doc as ChannelsDoc);
      if (batch.length === BATCH) {
        await this.detectFor(batch, prices, now);
        batch = [];
      }
    }
    if (batch.length) await this.detectFor(batch, prices, now);
  }

  private async detectFor(docs: ChannelsDoc[], prices: PriceMap, now: Date): Promise<void> {
    const users = collection<StoredUser>(COLLECTIONS.USERS);
    const rows = await users.find({ uid: { $in: docs.map((doc) => doc.uid) } }, { projection: { uid: 1, "data.watchlist": 1 } }).toArray();
    const lists = new Map(rows.map((row) => [row.uid, row.data?.watchlist ?? {}]));
    for (const doc of docs) {
      const channels = sendingTo(doc);
      if (!channels.length && !doc.rss) continue;
      const wanted = Object.values(lists.get(doc.uid) ?? {})
        .filter(hasAlert)
        .map(toAlert)
        .map(({ nearLowest, ...alert }) => ({ ...alert, atl: nearLowest }));
      const before = mergeAlerts(doc.state ?? [], wanted);
      const { crossings, alerts } = findCrossings(before, prices);
      if (JSON.stringify(alerts) === JSON.stringify(doc.state ?? [])) continue;
      // Events first. If the process dies in between, the next pass finds the same `rev` and writes no copy.
      for (const crossing of crossings) await storeEvent(eventFrom(doc.uid, doc.rev, crossing, channels, doc.locale, now));
      await channelDocs().updateOne({ uid: doc.uid, rev: doc.rev }, { $set: { state: alerts, rev: doc.rev + 1 } });
    }
  }

  private async deliver(now: Date): Promise<void> {
    const claimed = await claimDue(now);
    if (!claimed.length) return;
    const byAccount = new Map<string, Claimed[]>();
    for (const one of claimed) byAccount.set(one.event.uid, [...(byAccount.get(one.event.uid) ?? []), one]);
    const docs = await channelDocs()
      .find({ uid: { $in: [...byAccount.keys()] } })
      .toArray();
    const accounts = [...byAccount];
    const worker = async () => {
      for (let next = accounts.shift(); next; next = accounts.shift()) {
        const [uid, jobs] = next;
        await this.deliverTo(docs.find((doc) => doc.uid === uid) as ChannelsDoc | undefined, jobs).catch((error) =>
          reportError(error, "alerts")
        );
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
  }

  private async deliverTo(doc: ChannelsDoc | undefined, jobs: Claimed[]): Promise<void> {
    const started = Date.now();
    const open = doc ? sendingTo(doc) : [];
    const mails = jobs.filter((job) => job.delivery.channel === "email");
    if (mails.length) {
      const outcome: Sent =
        doc && open.includes("email")
          ? await sendAlertMail(
              doc,
              mails.map((job) => job.event),
              await this.supporters.isActive(doc.uid)
            )
          : { state: "skipped", error: "channel_off" };
      const now = new Date();
      const full = outcome.state === "skipped" && outcome.error === DAILY_LIMIT;
      for (const job of mails) {
        // An alert is old news tomorrow. The summary of the week is not: it waits for the mails of another day.
        if (full && job.event.kind === "weekly" && now.getTime() - job.event.at.getTime() < WEEKLY_PATIENCE_MS)
          await postpone(job, new Date(now.getTime() + WEEKLY_RETRY_MS));
        else await settle(job, outcome, now);
      }
    }
    /** The targets that failed in this pass, and when to go on with them. */
    const waiting = new Map<SendingChannel, Date>();
    for (const job of jobs) {
      const { channel } = job.delivery;
      if (channel === "email") continue;
      if (!doc || !sendingTo(doc).includes(channel)) {
        await settle(job, { state: "skipped", error: "channel_off" }, new Date());
        continue;
      }
      const goOnAt = waiting.get(channel) ?? (Date.now() - started > ACCOUNT_MS ? new Date(Date.now() + 60_000) : null);
      if (goOnAt) {
        await postpone(job, goOnAt);
        continue;
      }
      const outcome = await send(doc, channel, job.event);
      const now = new Date();
      const health = healthAfter(doc[channel]!, outcome.state === "sent", !!outcome.gone, now);
      Object.assign(doc[channel]!, health);
      const nextAt = await settle(job, outcome, now);
      if (outcome.state !== "sent") waiting.set(channel, new Date(Math.min(nextAt?.getTime() ?? Infinity, now.getTime() + MAX_WAIT_MS)));
      await saveHealth(doc.uid, channel, health);
    }
  }

  /** Sends a made-up alert through one channel, now. A success turns a channel that was off back on. */
  async test(uid: string, channel: string): Promise<void> {
    const taken = this.tests.take(uid, Date.now());
    if (!taken.ok) throw new ApiError(429, "rate_limited", `Too many tests. Try again in ${taken.retryAfter} seconds.`);
    const doc = (await channelDocs().findOne({ uid })) as ChannelsDoc | null;
    if (channel === "rss") throw badRequest("A feed has nothing to test: open its address.");
    if (!doc || !(channel in doc) || !["email", "webhook", "discord", "telegram"].includes(channel))
      throw notFound("This channel is not set up.");
    const event: AlertView = {
      id: `test_${randomText(12)}`,
      at: new Date(),
      kind: "below",
      slug: "ash_prime_set",
      name: "Ash Prime Set",
      price: 45,
      target: 50,
      title: "Ash Prime Set",
      body: wordsFor(doc.locale).test,
      path: "/set/ash_prime_set",
    };
    const outcome =
      channel === "email"
        ? await sendAlertMail(doc, [event], await this.supporters.isActive(uid))
        : await send(doc, channel as "webhook", event, true);
    if (channel !== "email" && outcome.state === "sent")
      await saveHealth(uid, channel as "webhook", healthAfter(doc[channel as "webhook"]!, true, false, new Date()));
    if (outcome.state === "skipped") throw new ApiError(429, "rate_limited", "The mails of today are used. Try again tomorrow.");
    if (outcome.state === "failed") throw new ApiError(502, "delivery_failed", `The test did not arrive: ${outcome.error}.`);
  }

  async removeAccount(uid: string): Promise<void> {
    await channelDocs().deleteOne({ uid });
    await alertEvents().deleteMany({ uid });
  }
}

function send(doc: ChannelsDoc, channel: Exclude<SendingChannel, "email">, event: AlertView, test = false): Promise<Sent> {
  if (channel === "webhook") return sendWebhook(doc.webhook!, event, test ? "test" : "price_alert");
  if (channel === "discord") return sendDiscord(doc.discord!, event);
  return sendTelegram(doc.telegram!, event);
}

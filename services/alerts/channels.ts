import { randomBytes } from "crypto";
import { COLLECTIONS } from "../../constants";
import { randomText } from "../account/ApiKeys";
import { collection } from "../collection";
import { mailEnabled } from "../mailer";
import { publicHttpsProblem } from "../net/publicHost";
import { apiOrigin } from "../publicOrigin";
import { ApiError, badRequest } from "../publicApi/params";
import type { StoredAlert } from "../pushEval";
import { sanitizeLocale } from "../userValidate";
import { telegram } from "./telegram";

/** Where an account wants to be told, next to the browser push that each device has on its own. */
export const CHANNELS = ["email", "webhook", "discord", "telegram", "rss"] as const;
export type Channel = (typeof CHANNELS)[number];
/** The ones that send something. The feed is only read. */
export type SendingChannel = Exclude<Channel, "rss">;

/** A delivery target that can break on the other side. */
interface Health {
  active: boolean;
  failureCount: number;
  failingSince: Date | null;
}
const HEALTHY: Health = { active: true, failureCount: 0, failingSince: null };

export interface ChannelsDoc {
  uid: string;
  locale: string;
  /** `stop`: the token of the unsubscribe link. */
  email?: { address: string; stop: string };
  webhook?: Health & { url: string; secret: string };
  discord?: Health & { url: string };
  telegram?: Health & { chatId: number; name: string };
  rss?: { secret: string };
  /** False when a supporter turned the weekly summary off. */
  weekly?: boolean;
  /** When the next weekly summary is due. */
  weeklyAt?: Date;
  /** What each alert was at the last pass, so one crossing tells once. */
  state: StoredAlert[];
  /**
   * Goes up with `state`. Part of the identity of an event: a pass that is repeated writes the same events. It starts at
   * the time the row is made, so an account that is deleted and made again does not repeat the numbers of its old events.
   */
  rev: number;
}

export const channelDocs = () => collection<ChannelsDoc>(COLLECTIONS.ALERT_CHANNELS);

/** The channels that get the next alert. */
export function sendingTo(doc: ChannelsDoc): SendingChannel[] {
  return [
    doc.email ? "email" : null,
    doc.webhook?.active ? "webhook" : null,
    doc.discord?.active ? "discord" : null,
    doc.telegram?.active ? "telegram" : null,
  ].filter((one): one is SendingChannel => !!one);
}

export const feedAddress = (secret: string): string => `${apiOrigin()}/alerts/feed/${secret}.xml`;
export const stopAddress = (token: string): string => `${apiOrigin()}/alerts/stop/${token}`;

const DISCORD_RE = /^https:\/\/(?:ptb\.|canary\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d+\/[\w-]+$/;

/** An address without its secret part, for the account page. */
function hint(url: string): string {
  const { host, pathname } = new URL(url);
  return `${host}${pathname.length > 16 ? `${pathname.slice(0, 12)}…` : pathname}`;
}

export async function readChannels(uid: string) {
  const doc = await channelDocs().findOne({ uid });
  const health = (one?: Health) => (one ? { active: one.active, failingSince: one.failingSince?.toISOString() ?? null } : {});
  return {
    available: { email: mailEnabled(), webhook: true, discord: true, telegram: telegram.enabled(), rss: true },
    channels: {
      email: doc?.email ? { address: doc.email.address } : null,
      webhook: doc?.webhook ? { target: hint(doc.webhook.url), ...health(doc.webhook) } : null,
      discord: doc?.discord ? { target: hint(doc.discord.url), ...health(doc.discord) } : null,
      telegram: doc?.telegram ? { target: doc.telegram.name, ...health(doc.telegram) } : null,
      rss: doc?.rss ? { url: feedAddress(doc.rss.secret) } : null,
    },
    weekly: doc?.weekly !== false,
  };
}

type Change = Partial<Pick<ChannelsDoc, Channel | "weekly">>;

async function save(uid: string, change: Change, locale?: unknown): Promise<void> {
  await channelDocs().updateOne(
    { uid },
    {
      $set: { ...change, ...(typeof locale === "string" ? { locale: sanitizeLocale(locale) } : {}) },
      $setOnInsert: { state: [], rev: Date.now(), ...(typeof locale === "string" ? {} : { locale: "en" }) },
    },
    { upsert: true }
  );
}

/** Turns a channel on, or changes it. The answer carries a new secret when there is one: it is not shown again. */
export async function setChannel(
  user: { uid: string; email: string | null; emailVerified: boolean },
  channel: string,
  body: Record<string, unknown>
): Promise<{ secret?: string }> {
  const { uid } = user;
  const url = typeof body.url === "string" ? body.url.trim() : "";
  switch (channel) {
    case "email": {
      if (!mailEnabled()) throw new ApiError(503, "unavailable", "Mail alerts are off right now.");
      // Only the address that the sign-in proved. Any other would let a person fill the inbox of somebody else.
      if (!user.email || !user.emailVerified) throw badRequest("Your account has no verified email address.");
      await save(uid, { email: { address: user.email, stop: randomText(32) } }, body.locale);
      return {};
    }
    case "webhook": {
      if (url.length > 500) throw badRequest("The address is too long.");
      const problem = publicHttpsProblem(url);
      if (problem) throw badRequest(problem);
      const secret = `whsec_${randomBytes(24).toString("base64url")}`;
      await save(uid, { webhook: { url, secret, ...HEALTHY } }, body.locale);
      return { secret };
    }
    case "discord":
      if (!DISCORD_RE.test(url))
        throw badRequest("That is not the address of a Discord webhook. Copy it from the channel settings: Integrations, Webhooks.");
      await save(uid, { discord: { url, ...HEALTHY } }, body.locale);
      return {};
    case "rss":
      // Asking again makes a new address, and the old one stops working.
      await save(uid, { rss: { secret: randomText(32) } }, body.locale);
      return {};
    default:
      throw badRequest("There is no such channel.");
  }
}

export const setWeekly = (uid: string, on: boolean): Promise<void> => save(uid, { weekly: on });

export const linkTelegram = (uid: string, chatId: number, name: string, locale: string): Promise<void> =>
  save(uid, { telegram: { chatId, name, ...HEALTHY } }, locale);

/** The row stays also without channels: `state` is what keeps a channel that comes back from telling the same again. */
export async function removeChannel(uid: string, channel: string): Promise<void> {
  if (!CHANNELS.includes(channel as Channel)) throw badRequest("There is no such channel.");
  await channelDocs().updateOne({ uid }, { $unset: { [channel]: "" } } as any);
}

/** `/stop` in the chat with the bot. */
export async function unlinkTelegram(chatId: number): Promise<boolean> {
  const { modifiedCount } = await channelDocs().updateMany({ "telegram.chatId": chatId }, { $unset: { telegram: "" } } as any);
  return modifiedCount > 0;
}

/** The unsubscribe link of a mail. */
export async function stopEmail(token: string): Promise<boolean> {
  if (!/^[A-Za-z0-9]{32}$/.test(token)) return false;
  const { modifiedCount } = await channelDocs().updateOne({ "email.stop": token }, { $unset: { email: "" } } as any);
  return modifiedCount > 0;
}

const OFF_AFTER_FAILURES = 15;
const OFF_AFTER_MS = 24 * 60 * 60_000;

/**
 * The health of a target after a delivery. It goes off only with both: many failures, and a day of them. A target that
 * is down for ten minutes on a busy day must not lose its alerts for good. `gone`: the other side said it is deleted.
 */
export function healthAfter(before: Health, ok: boolean, gone: boolean, now: Date): Health {
  if (ok) return HEALTHY;
  const failureCount = before.failureCount + 1;
  const failingSince = before.failingSince ?? now;
  const dead = gone || (failureCount >= OFF_AFTER_FAILURES && now.getTime() - failingSince.getTime() >= OFF_AFTER_MS);
  return { active: !dead, failureCount, failingSince };
}

export async function saveHealth(uid: string, channel: Exclude<SendingChannel, "email">, health: Health): Promise<void> {
  // The filter keeps a channel that the person removed in the meantime from coming back half-written.
  await channelDocs().updateOne({ uid, [channel]: { $exists: true } } as any, {
    $set: {
      [`${channel}.active`]: health.active,
      [`${channel}.failureCount`]: health.failureCount,
      [`${channel}.failingSince`]: health.failingSince,
    } as any,
  });
}

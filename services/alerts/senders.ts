import { createHash, createHmac } from "crypto";
import { SUPPORTER } from "../../app/app/utils/apiLimits";
import { takeDaily } from "../dailyCounter";
import { escapeHtml, sendMail, supportAddress } from "../mailer";
import { postToPublicUrl } from "../net/publicHost";
import { siteOrigin } from "../publicOrigin";
import { itemPath } from "../publicApi/market";
import { stopAddress, type ChannelsDoc } from "./channels";
import type { AlertEvent, Outcome } from "./events";
import { wordsFor } from "./messages";
import { telegram } from "./telegram";

/** Mails a day for the whole site (with the 15 of the feedback form, 80). */
export const MAILS_PER_DAY = 65;
/** The last ones of a day are for the accounts that support the site. */
export const MAILS_FOR_ALL = 45;

/** The count outlives a deleted account for up to three days, so it does not carry its id. */
const fingerprint = (uid: string): string => createHash("sha256").update(uid).digest("hex").slice(0, 24);

export type Sent = Outcome & { gone?: boolean };
export type AlertView = Pick<AlertEvent, "id" | "at" | "kind" | "slug" | "name" | "price" | "target" | "title" | "body" | "path">;

const failed = (error: string, gone = false): Sent => ({ state: "failed", error, gone, final: gone });
/** The code of a network error. Its message can carry the address, which is a secret of the user. */
const reason = (error: unknown): string => String((error as { code?: string }).code ?? "no answer").slice(0, 60);

/** The receiver computes the same over the time and the exact body, and refuses an old time. */
export function signature(secret: string, body: string, unixSeconds: number): string {
  return `t=${unixSeconds},v1=${createHmac("sha256", secret).update(`${unixSeconds}.${body}`).digest("hex")}`;
}

export function webhookBody(event: AlertView, type: "price_alert" | "test"): string {
  if (event.kind === "weekly")
    return JSON.stringify({
      id: event.id,
      type: "weekly_summary",
      createdAt: event.at.toISOString(),
      pageUrl: siteOrigin() + event.path,
      message: `${event.title}\n${event.body}`,
    });
  return JSON.stringify({
    id: event.id,
    type,
    createdAt: event.at.toISOString(),
    item: { slug: event.slug, name: event.name, pageUrl: siteOrigin() + itemPath({ url_name: event.slug, item_name: event.name }) },
    alert: { kind: event.kind === "atl" ? "near_lowest" : event.kind, target: event.target },
    price: event.price,
    message: `${event.title}. ${event.body}`,
  });
}

async function post(url: string, body: string, headers: Record<string, string>, goneOn: number[]): Promise<Sent> {
  try {
    const { ok, status } = await postToPublicUrl(url, body, headers);
    return ok ? { state: "sent" } : failed(`HTTP ${status}`, goneOn.includes(status));
  } catch (error) {
    return failed(reason(error));
  }
}

export function sendWebhook(
  target: NonNullable<ChannelsDoc["webhook"]>,
  event: AlertView,
  type: "price_alert" | "test" = "price_alert"
): Promise<Sent> {
  const body = webhookBody(event, type);
  const headers = {
    "user-agent": "TennoLedger-Webhook/1",
    "x-tenno-event": event.kind === "weekly" ? "weekly_summary" : type,
    "x-tenno-signature": signature(target.secret, body, Math.floor(Date.now() / 1000)),
  };
  return post(target.url, body, headers, [410]);
}

const GOLD = 0xc9a84c;
export function sendDiscord(target: NonNullable<ChannelsDoc["discord"]>, event: AlertView): Promise<Sent> {
  const body = JSON.stringify({
    username: "Tenno Ledger",
    embeds: [
      {
        title: event.title.slice(0, 250),
        description: event.body.slice(0, 2000),
        url: siteOrigin() + event.path,
        color: GOLD,
        timestamp: event.at.toISOString(),
      },
    ],
    allowed_mentions: { parse: [] },
  });
  return post(target.url, body, {}, [401, 403, 404]);
}

export async function sendTelegram(target: NonNullable<ChannelsDoc["telegram"]>, event: AlertView): Promise<Sent> {
  try {
    await telegram.send(target.chatId, `${event.title}\n${event.body}\n${siteOrigin()}${event.path}`);
    return { state: "sent" };
  } catch (error) {
    const { status } = error as { status?: number };
    // 403: the person blocked the bot. 400: the chat is not there any more.
    return failed(status ? `HTTP ${status}` : reason(error), status === 403 || status === 400);
  }
}

export function alertMail(doc: ChannelsDoc, events: AlertView[]) {
  const words = wordsFor(doc.locale);
  const { stop } = doc.email!;
  const site = siteOrigin();
  const account = `${site}${doc.locale === "en" ? "" : `/${doc.locale}`}/account`;
  const subject =
    events.length === 1 ? events[0].title : `${words.several(events.length)}: ${events.map((one) => one.name).join(", ")}`.slice(0, 140);
  const text = [
    ...events.map((one) => `${one.title}\n${one.body}\n${site}${one.path}`),
    `${words.why}\n${words.manage}: ${account}\n${words.stop}: ${stopAddress(stop)}`,
  ].join("\n\n");
  const block = (one: AlertView) =>
    `<tr><td style="padding:16px 0;border-bottom:1px solid #e4dcc6"><div style="font-size:17px;font-weight:600;color:#1d1a12">${escapeHtml(one.title)}</div><div style="padding:4px 0 10px;color:#4b4638">${escapeHtml(one.body).replace(/\n/g, "<br>")}</div><a href="${escapeHtml(site + one.path)}" style="color:#7a5c12;font-weight:600">${escapeHtml(one.kind === "weekly" ? words.weekOpen : words.open)}</a></td></tr>`;
  const html = `<!doctype html><html lang="${doc.locale}"><body style="margin:0;background:#f7f4ec"><table role="presentation" width="100%"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" style="max-width:520px;background:#fff;border-top:3px solid #c9a84c;padding:8px 24px 20px;font:15px/1.5 Arial,sans-serif">${events.map(block).join("")}<tr><td style="padding-top:16px;font-size:13px;color:#6b6554">${escapeHtml(words.why)}<br><a href="${escapeHtml(account)}" style="color:#6b6554">${escapeHtml(words.manage)}</a> · <a href="${escapeHtml(stopAddress(stop))}" style="color:#6b6554">${escapeHtml(words.stop)}</a></td></tr></table></td></tr></table></body></html>`;
  return {
    to: doc.email!.address,
    subject,
    text,
    html,
    replyTo: supportAddress(),
    // One-click unsubscribe, as Gmail and Yahoo ask of automatic mail (RFC 8058).
    headers: {
      "List-Unsubscribe": `<${stopAddress(stop)}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      "Auto-Submitted": "auto-generated",
    },
  };
}

/** One mail with every alert of the pass. */
export async function sendAlertMail(doc: ChannelsDoc, events: AlertView[], supporter: boolean): Promise<Sent> {
  const own = supporter ? SUPPORTER.alertMails.supporter : SUPPORTER.alertMails.account;
  const all = supporter ? MAILS_PER_DAY : MAILS_FOR_ALL;
  if (!(await takeDaily(`mail:${fingerprint(doc.uid)}`, own)) || !(await takeDaily("mail:alerts", all)))
    return { state: "skipped", error: "daily_limit" };
  try {
    await sendMail(alertMail(doc, events));
    return { state: "sent" };
  } catch (error) {
    // 5xx from the mail server is a refusal that a new try does not change.
    const code = (error as { responseCode?: number }).responseCode;
    return { state: "failed", error: code ? `SMTP ${code}` : reason(error), final: !!code && code >= 500 };
  }
}

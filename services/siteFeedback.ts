import { randomBytes } from "crypto";
import { COLLECTIONS } from "../constants";
import { looksAutomated, makeTicketId, readFeedback, type FeedbackError, type FeedbackRecord } from "../app/app/utils/siteFeedback";
import { collection, isDuplicateKey } from "./collection";
import { takeDaily } from "./dailyCounter";
import { reportError } from "./ErrorReporting";
import { escapeHtml, mailEnabled, sendMail, supportAddress, type Mail } from "./mailer";
import { CallLimit } from "./publicApi/limits";
import { ApiError } from "./publicApi/params";
import { siteOrigin } from "./publicOrigin";

/** Suggestions and bug reports. Stored first and mailed after: a mail that fails loses nothing. */
interface FeedbackDoc extends FeedbackRecord {
  ticketId: string;
  uid: string | null;
  userAgent: string | null;
  status: "open" | "closed";
  createdAt: Date;
}

/** With the ones of the alerts, 80 a day. */
const MAILS_PER_DAY = 15;
const PROBLEMS: Record<FeedbackError, string> = {
  kind: "Choose a suggestion or a bug.",
  message_short: "Write at least 10 characters.",
  message_long: "Write up to 4,000 characters.",
  email: "The email address is not valid.",
};

export function feedbackMail(doc: FeedbackDoc): Omit<Mail, "html"> {
  const rows: [string, string][] = [
    ["Page", siteOrigin() + doc.path],
    ["Language", doc.locale],
    ["Reply to", doc.email ?? "no address left"],
    ["Signed in", doc.uid ? "yes" : "no"],
    ["Date", doc.createdAt.toISOString()],
    ...(doc.tech
      ? ([
          ["Browser", doc.userAgent ?? "-"],
          ["Window", doc.tech.viewport ?? "-"],
          ["Screen", doc.tech.screen ?? "-"],
          ["Browser language", doc.tech.language ?? "-"],
        ] as [string, string][])
      : []),
  ];
  return {
    to: supportAddress(),
    subject: `[${doc.ticketId}] Tenno Ledger: ${doc.message.split("\n")[0].slice(0, 60)}`,
    text: `${doc.message}\n\n${rows.map(([name, value]) => `${name}: ${value}`).join("\n")}\n\nStored in ${COLLECTIONS.FEEDBACK} with ticketId ${doc.ticketId}.`,
    ...(doc.email ? { replyTo: doc.email } : {}),
  };
}

export class SiteFeedback {
  private limit = new CallLimit(5, 30);

  /** `caller`: the address, used for the limit and never stored. */
  async receive(body: unknown, caller: string, uid: string | null, userAgent: string | undefined): Promise<{ ok: true; ticketId: string }> {
    const input = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
    if (!this.limit.take(caller, Date.now()).ok) throw new ApiError(429, "rate_limited", "Too many messages. Try again later.");
    const read = readFeedback(input);
    if ("error" in read) throw new ApiError(400, read.error, PROBLEMS[read.error]);
    // A program gets the same answer as a person, so it does not learn what gave it away.
    if (looksAutomated(input)) return { ok: true, ticketId: makeTicketId(read.record.kind, randomBytes(5)) };
    const doc = await this.store({
      ...read.record,
      uid,
      userAgent: read.record.tech ? (userAgent ?? "").slice(0, 300) || null : null,
      status: "open",
      createdAt: new Date(),
    });
    void this.notify(doc).catch((error) => reportError(error, "feedback mail"));
    return { ok: true, ticketId: doc.ticketId };
  }

  /** For the deletion of an account. */
  async removeAccount(uid: string): Promise<void> {
    await collection<FeedbackDoc>(COLLECTIONS.FEEDBACK).deleteMany({ uid });
  }

  private async store(record: Omit<FeedbackDoc, "ticketId">): Promise<FeedbackDoc> {
    for (let attempt = 0; ; attempt++) {
      const doc = { ...record, ticketId: makeTicketId(record.kind, randomBytes(5)) };
      try {
        await collection<FeedbackDoc>(COLLECTIONS.FEEDBACK).insertOne({ ...doc });
        return doc;
      } catch (error) {
        if (!isDuplicateKey(error) || attempt >= 4) throw error;
      }
    }
  }

  private async notify(doc: FeedbackDoc): Promise<void> {
    if (!mailEnabled() || !(await takeDaily("mail:feedback", MAILS_PER_DAY))) return;
    const mail = feedbackMail(doc);
    await sendMail({ ...mail, html: `<pre style="white-space:pre-wrap;font:14px/1.5 Arial,sans-serif">${escapeHtml(mail.text)}</pre>` });
  }
}

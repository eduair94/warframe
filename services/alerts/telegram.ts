import { createHash, createHmac, timingSafeEqual } from "crypto";
import axios from "axios";
import { apiOrigin } from "../publicOrigin";

/**
 * The Telegram bot. Off until its token is in the environment. The other secrets it needs come from the token, so there
 * is one value to keep and nothing to agree by hand.
 */
const token = (): string => process.env.TELEGRAM_BOT_TOKEN || "";
const derived = (use: string): string => createHash("sha256").update(`${token()}:${use}`).digest("hex");

const LINK_SECONDS = 15 * 60;
const sign = (data: string): string => createHmac("sha256", derived("link")).update(data).digest("base64url").slice(0, 22);
/** Bytes, not characters: a letter outside ASCII has the same length as text and not as a buffer. */
const same = (a: string, b: string): boolean => {
  const [left, right] = [Buffer.from(a), Buffer.from(b)];
  return left.length === right.length && timingSafeEqual(left, right);
};

/** Telegram takes up to 64 characters after `start=`, only letters, digits, `_` and `-`. */
export function linkToken(uid: string, now = Date.now()): string {
  const body = `${Math.floor(now / 1000 + LINK_SECONDS).toString(36)}_${uid}`;
  return `${sign(body)}${body}`;
}

/** The account in a link token, or null when it is old or was changed. */
export function readLinkToken(text: string, now = Date.now()): string | null {
  const body = text.slice(22);
  const match = /^([0-9a-z]{6,8})_([A-Za-z0-9]{1,36})$/.exec(body);
  if (!match || !same(text.slice(0, 22), sign(body))) return null;
  return parseInt(match[1], 36) * 1000 >= now ? match[2] : null;
}

class TelegramBot {
  private username = "";

  enabled(): boolean {
    return !!this.username;
  }

  async call(method: string, body: object): Promise<any> {
    const { data, status } = await axios.post(`https://api.telegram.org/bot${token()}/${method}`, body, {
      timeout: 10_000,
      validateStatus: () => true,
    });
    if (!data?.ok)
      throw Object.assign(new Error(`telegram ${method}: ${status} ${String(data?.description ?? "").slice(0, 120)}`), { status });
    return data.result;
  }

  /** Learns the bot's name and tells Telegram where to send messages. The channel stays off when this fails. */
  async start(): Promise<void> {
    if (!token()) return;
    try {
      const { username } = await this.call("getMe", {});
      await this.call("setWebhook", {
        url: `${apiOrigin()}/telegram/webhook`,
        secret_token: derived("webhook"),
        allowed_updates: ["message"],
      });
      this.username = username;
    } catch (error) {
      // The message of axios may carry the address, which has the token in it.
      console.error("[telegram] the bot did not start:", (error as { status?: number }).status ?? "no answer");
    }
  }

  linkUrl(uid: string): string {
    return `https://t.me/${this.username}?start=${linkToken(uid)}`;
  }

  fromTelegram(header: unknown): boolean {
    return !!token() && typeof header === "string" && same(header, derived("webhook"));
  }

  send(chatId: number, text: string): Promise<void> {
    return this.call("sendMessage", { chat_id: chatId, text, link_preview_options: { is_disabled: true } });
  }
}

export const telegram = new TelegramBot();

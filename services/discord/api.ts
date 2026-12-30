import { createPublicKey, verify, type KeyObject } from "crypto";
import axios from "axios";
import { derivedSecret, LINK_SECONDS, sameText, shortSignature, SIGNATURE_CHARS } from "../botSecret";

/** Calls to Discord, and the checks of what comes from it. Off until the bot token is in the environment. */
const token = (): string => process.env.DISCORD_BOT_TOKEN || "";
export const discordConfigured = (): boolean => !!token();

export class DiscordError extends Error {
  constructor(
    readonly status: number,
    /** Discord's own number, such as 10007 for somebody who is not in the server. */
    readonly code: number,
    readonly retryAfterMs: number,
    where: string
  ) {
    super(`discord ${where}: ${status} ${code}`);
  }
}

/** `path` without its ids goes to the error text: the address of an interaction has a token in it. */
export async function discordCall(method: "GET" | "PUT" | "POST" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<any> {
  const { data, status } = await axios.request({
    method,
    url: `https://discord.com/api/v10${path}`,
    data: body,
    headers: { Authorization: `Bot ${token()}`, "User-Agent": "DiscordBot (https://tennoledger.com, 1.0)" },
    timeout: 10_000,
    validateStatus: () => true,
  });
  if (status < 300) return data;
  throw new DiscordError(status, Number(data?.code) || 0, Math.ceil((Number(data?.retry_after) || 0) * 1000), `${method} ${path.split("/")[1]}`);
}

/** The key that Discord shows as 64 hex digits, as Node wants it. */
export const publicKeyOf = (hex: string): KeyObject =>
  createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(hex, "hex")]), format: "der", type: "spki" });

const MAX_AGE_SECONDS = 5 * 60;

/** Whether Discord wrote this request, just now. */
export function fromDiscord(key: KeyObject, headers: Record<string, unknown>, rawBody: string, now = Date.now()): boolean {
  const signature = headers["x-signature-ed25519"];
  const timestamp = headers["x-signature-timestamp"];
  if (typeof signature !== "string" || !/^[0-9a-f]{128}$/i.test(signature)) return false;
  if (typeof timestamp !== "string" || !(Math.abs(now / 1000 - Number(timestamp)) <= MAX_AGE_SECONDS)) return false;
  return verify(null, Buffer.from(timestamp + rawBody), key, Buffer.from(signature, "hex"));
}

export interface DiscordPerson {
  id: string;
  name: string;
}

const sign = (data: string): string => shortSignature(derivedSecret(token(), "link"), data);

/** Proves on the site that the holder writes from this Discord account: only the bot, answering that person, makes one. */
export function discordToken({ id, name }: DiscordPerson, now = Date.now()): string {
  const body = `${Math.floor(now / 1000 + LINK_SECONDS).toString(36)}.${id}.${Buffer.from(name.slice(0, 40)).toString("base64url")}`;
  return `${sign(body)}${body}`;
}

/** The person in a link token, or null when it is old or was changed. */
export function readDiscordToken(text: unknown, now = Date.now()): DiscordPerson | null {
  if (typeof text !== "string" || !discordConfigured()) return null;
  const body = text.slice(SIGNATURE_CHARS);
  const match = /^([0-9a-z]{6,8})\.(\d{5,20})\.([\w-]{1,240})$/.exec(body);
  if (!match || !sameText(text.slice(0, SIGNATURE_CHARS), sign(body))) return null;
  if (parseInt(match[1], 36) * 1000 < now) return null;
  return { id: match[2], name: Buffer.from(match[3], "base64url").toString("utf8") };
}

/** The result, or null when it takes longer. */
export function within<T>(ms: number, work: Promise<T>): Promise<T | null> {
  let timer: NodeJS.Timeout;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

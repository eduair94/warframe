import { createHash, createHmac, timingSafeEqual } from "crypto";

/** What a chat bot needs besides its token, made from that token: one value to keep and nothing to agree by hand. */
export const derivedSecret = (token: string, use: string): string => createHash("sha256").update(`${token}:${use}`).digest("hex");

/** Short enough for the address of a link. */
export const shortSignature = (secret: string, data: string): string =>
  createHmac("sha256", secret).update(data).digest("base64url").slice(0, SIGNATURE_CHARS);
export const SIGNATURE_CHARS = 22;

/** Bytes, not characters: a letter outside ASCII has the same length as text and not as a buffer. */
export function sameText(a: string, b: string): boolean {
  const [left, right] = [Buffer.from(a), Buffer.from(b)];
  return left.length === right.length && timingSafeEqual(left, right);
}

/** How long the link that joins a chat account with a site account works. */
export const LINK_SECONDS = 15 * 60;

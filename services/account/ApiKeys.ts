import { createHash, randomBytes } from "crypto";
import { COLLECTIONS } from "../../constants";
import { collection } from "../collection";
import { badRequest, notFound, ApiError } from "../publicApi/params";

/** What a key may do. Every key reads. */
export const KEY_SCOPES = ["read", "alerts:write"] as const;
export type KeyScope = (typeof KEY_SCOPES)[number];

export const KEY_PREFIX = "tenno_";
export const MAX_KEYS = 5;
const KEY_RE = /^tenno_[A-Za-z0-9]{40}$/;
/** A key in constant use would otherwise write to the database on every call. */
const USED_EVERY_MS = 5 * 60_000;
/** How long a checked key is trusted without asking the database. Deleting a key clears it at once. */
const TRUST_MS = 60_000;

interface KeyDoc {
  id: string;
  uid: string;
  name: string;
  /** SHA-256. The key itself is shown once and never stored: 40 random characters cannot be guessed from it. */
  hash: string;
  /** The last four characters, to tell keys apart in the list. */
  tail: string;
  scopes: KeyScope[];
  createdAt: string;
  lastUsedAt: string | null;
}
export type KeyRecord = Omit<KeyDoc, "uid" | "hash">;

const keys = () => collection<KeyDoc>(COLLECTIONS.API_KEYS);
const hashOf = (key: string): string => createHash("sha256").update(key).digest("hex");
const view = ({ id, name, tail, scopes, createdAt, lastUsedAt }: KeyDoc): KeyRecord => ({ id, name, tail, scopes, createdAt, lastUsedAt });

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
/** `length` characters with no bias: bytes past the last full turn of the alphabet are thrown away. */
export function randomText(length: number): string {
  let text = "";
  while (text.length < length) {
    for (const byte of randomBytes(length * 2)) {
      if (byte < 248 && text.length < length) text += ALPHABET[byte % 62];
    }
  }
  return text;
}

export const looksLikeKey = (text: string): boolean => text.startsWith(KEY_PREFIX);

export class ApiKeys {
  private trusted = new Map<string, { doc: KeyDoc; until: number }>();

  async list(uid: string): Promise<KeyRecord[]> {
    return (await keys().find({ uid }).sort({ createdAt: 1 }).toArray()).map(view);
  }

  async create(uid: string, body: { name?: unknown; scopes?: unknown }): Promise<{ key: string; record: KeyRecord }> {
    const name = typeof body?.name === "string" ? body.name.replace(/\s+/g, " ").trim().slice(0, 60) : "";
    if (!name) throw badRequest("Give the key a name.");
    const asked = Array.isArray(body.scopes) ? body.scopes : [];
    if (asked.some((one) => !KEY_SCOPES.includes(one))) throw badRequest(`"scopes" takes: ${KEY_SCOPES.join(", ")}.`);
    if ((await keys().countDocuments({ uid })) >= MAX_KEYS)
      throw new ApiError(409, "limit", `An account has up to ${MAX_KEYS} keys. Delete one first.`);
    const key = KEY_PREFIX + randomText(40);
    const doc: KeyDoc = {
      id: randomText(12),
      uid,
      name,
      hash: hashOf(key),
      tail: key.slice(-4),
      scopes: KEY_SCOPES.filter((scope) => scope === "read" || asked.includes(scope)),
      createdAt: new Date().toISOString(),
      lastUsedAt: null,
    };
    await keys().insertOne({ ...doc });
    return { key, record: view(doc) };
  }

  async remove(uid: string, id: string): Promise<void> {
    const { deletedCount } = await keys().deleteOne({ uid, id: String(id) });
    this.forget(uid);
    if (!deletedCount) throw notFound("There is no such key.");
  }

  async removeAll(uid: string): Promise<void> {
    await keys().deleteMany({ uid });
    this.forget(uid);
  }

  private forget(uid: string): void {
    for (const [hash, { doc }] of this.trusted) if (doc.uid === uid) this.trusted.delete(hash);
  }

  /** The owner and permissions of a key, or null. */
  async verify(key: string): Promise<{ uid: string; scopes: KeyScope[] } | null> {
    if (!KEY_RE.test(key)) return null;
    const hash = hashOf(key);
    const now = Date.now();
    let hit = this.trusted.get(hash);
    if (!hit || hit.until <= now) {
      const doc = await keys().findOne({ hash });
      if (!doc) {
        this.trusted.delete(hash);
        return null;
      }
      if (this.trusted.size > 5000) this.trusted.clear();
      hit = { doc, until: now + TRUST_MS };
      this.trusted.set(hash, hit);
    }
    const { doc } = hit;
    if (!doc.lastUsedAt || now - Date.parse(doc.lastUsedAt) > USED_EVERY_MS) {
      doc.lastUsedAt = new Date(now).toISOString();
      void keys()
        .updateOne({ hash }, { $set: { lastUsedAt: doc.lastUsedAt } })
        .catch(() => {});
    }
    return { uid: doc.uid, scopes: doc.scopes };
  }
}

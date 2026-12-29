import { Binary } from "mongodb";
import { COLLECTIONS } from "../../constants";
import {
  CHAT_MAX_AGE_MS,
  isChatId,
  MAX_CHATS,
  mergeChats,
  readChat,
  sameChat,
  type AssistantChat,
} from "../../app/app/utils/assistant/chats";
import { imageIds, isImageData, keptImages, MAX_IMAGE_BYTES } from "../../app/app/utils/assistant/images";
import { collection, isDuplicateKey } from "../collection";
import { ApiError, badRequest, notFound } from "../publicApi/params";

/**
 * The conversations of a person who chose to keep them in the account. Every query carries the uid of the session, never
 * one that the browser sent. Nothing here logs what a conversation says.
 */
interface ChatDoc {
  uid: string;
  chatId: string;
  title: string;
  renamedAt?: number;
  startedAt: number;
  activityAt: number;
  /** The conversation as JSON. Empty once it is deleted. */
  body: string;
  images: string[];
  rev: number;
  /** A deleted one stays, empty, so another device does not bring it back. It goes with `expiresAt`. */
  deletedAt: number | null;
  expiresAt: Date;
}
interface ImageDoc {
  uid: string;
  imageId: string;
  mime: string;
  data: Binary;
  expiresAt: Date;
}

const chats = () => collection<ChatDoc>(COLLECTIONS.CHATS);
const pictures = () => collection<ImageDoc>(COLLECTIONS.CHAT_IMAGES);

/** Kept and deleted ones together. */
const MAX_ROWS = 500;
/** A conversation weighs up to 500 KB, and a picture up to 600 KB, which is 800 KB in base64. */
export const MAX_CHAT_BODY = 1_200_000;

const expiry = (from: number): Date => new Date(from + CHAT_MAX_AGE_MS);

export function chatId(raw: unknown): string {
  if (!isChatId(raw)) throw badRequest("That identifier is not valid.");
  return raw;
}

const columns = (chat: AssistantChat) => ({
  title: chat.title,
  ...(chat.renamedAt === undefined ? {} : { renamedAt: chat.renamedAt }),
  startedAt: chat.createdAt,
  activityAt: chat.updatedAt,
  body: JSON.stringify(chat),
  images: imageIds(chat),
  expiresAt: expiry(chat.updatedAt),
});

function stored(row: Pick<ChatDoc, "body">): AssistantChat | null {
  try {
    return readChat(JSON.parse(row.body), Date.now());
  } catch {
    return null;
  }
}

export async function listChats(uid: string) {
  const rows = await chats()
    .find({ uid, deletedAt: null }, { projection: { body: 0 } })
    .sort({ activityAt: -1 })
    .limit(MAX_CHATS)
    .toArray();
  return rows.map((row) => ({
    id: row.chatId,
    title: row.title,
    renamedAt: row.renamedAt,
    createdAt: row.startedAt,
    updatedAt: row.activityAt,
    rev: row.rev,
  }));
}

export async function getChat(uid: string, id: string) {
  const row = await chats().findOne({ uid, chatId: id, deletedAt: null });
  const chat = row && stored(row);
  if (!row || !chat) throw notFound("There is no such conversation.");
  return { chat, rev: row.rev };
}

/** The pictures that a live conversation names, the newest first. */
async function named(uid: string): Promise<Set<string>> {
  const rows = await chats()
    .find({ uid, deletedAt: null }, { projection: { images: 1, activityAt: 1 } })
    .toArray();
  return keptImages(rows.map((row) => ({ images: row.images, usedAt: row.activityAt })));
}

async function sweep(uid: string): Promise<void> {
  await pictures().deleteMany({ uid, imageId: { $nin: [...(await named(uid))] } });
}

/** Room in a full account: the conversation unused for longest goes. False when that one is the new one. */
async function makeRoom(uid: string, chat: AssistantChat): Promise<boolean> {
  const over = await chats()
    .find({ uid, deletedAt: null }, { projection: { chatId: 1, activityAt: 1 } })
    .sort({ activityAt: -1 })
    .skip(MAX_CHATS - 1)
    .toArray();
  if (!over.length) return true;
  if (chat.updatedAt <= over[0].activityAt) return false;
  await chats().deleteMany({ uid, deletedAt: null, chatId: { $in: over.map((row) => row.chatId) } });
  await sweep(uid);
  return true;
}

export type ChatWrite = { goneAt: number } | { rev: number; chat?: AssistantChat };

/**
 * Joins the copy of a device with the one of the account. The write only enters over the revision that was read: two
 * devices that save at once are two joins, one after the other.
 */
export async function putChat(uid: string, id: string, body: unknown): Promise<ChatWrite> {
  const chat = readChat(body, Date.now());
  if (!chat || chat.id !== id) throw badRequest("The conversation is not valid.");
  for (let attempt = 0; attempt < 5; attempt++) {
    const row = await chats().findOne({ uid, chatId: id });
    if (row?.deletedAt) return { goneAt: row.deletedAt };
    if (!row) {
      if ((await chats().countDocuments({ uid })) >= MAX_ROWS) throw new ApiError(409, "limit", "There are too many conversations.");
      if (!(await makeRoom(uid, chat))) return { goneAt: Date.now() };
      try {
        await chats().insertOne({ uid, chatId: id, rev: 1, deletedAt: null, ...columns(chat) });
        return { rev: 1 };
      } catch (error) {
        if (isDuplicateKey(error)) continue;
        throw error;
      }
    }
    const before = stored(row);
    const merged = before ? mergeChats(before, chat) : chat;
    const back = sameChat(merged, chat) ? {} : { chat: merged };
    if (before && sameChat(merged, before)) return { rev: row.rev, ...back };
    const { modifiedCount } = await chats().updateOne(
      { uid, chatId: id, rev: row.rev, deletedAt: null },
      { $set: { ...columns(merged), rev: row.rev + 1 } }
    );
    if (!modifiedCount) continue;
    const images = imageIds(merged);
    if (images.length) await pictures().updateMany({ uid, imageId: { $in: images } }, { $set: { expiresAt: expiry(merged.updatedAt) } });
    if (row.images?.some((one) => !images.includes(one))) await sweep(uid);
    return { rev: row.rev + 1, ...back };
  }
  throw new ApiError(503, "busy", "Another device is saving this conversation.");
}

export async function getPicture(uid: string, imageId: string): Promise<string> {
  const row = await pictures().findOne({ uid, imageId });
  if (!row) throw notFound("There is no such picture.");
  return `data:${row.mime};base64,${Buffer.from(row.data.buffer as Uint8Array).toString("base64")}`;
}

/** The first bytes of each format: the type that the browser says is not enough. */
const SIGNATURES: [string, (bytes: Buffer) => boolean][] = [
  ["image/jpeg", (bytes) => bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))],
  ["image/png", (bytes) => bytes.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))],
  ["image/webp", (bytes) => bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP"],
];

export function readPicture(value: unknown): { mime: string; data: Buffer } | null {
  if (!isImageData(value)) return null;
  const data = Buffer.from(value.slice(value.indexOf(",") + 1), "base64");
  const mime = SIGNATURES.find(([, matches]) => matches(data))?.[0];
  return mime && data.length <= MAX_IMAGE_BYTES ? { mime, data } : null;
}

/** Keeps a picture that a conversation of the account names. No other has a way in. */
export async function putPicture(uid: string, imageId: string, value: unknown): Promise<void> {
  const picture = readPicture(value);
  if (!picture) throw badRequest("The picture is not valid.");
  if (!(await named(uid)).has(imageId)) throw notFound("No conversation has that picture.");
  try {
    await pictures().insertOne({ uid, imageId, mime: picture.mime, data: new Binary(picture.data), expiresAt: expiry(Date.now()) });
  } catch (error) {
    // It arrived twice: a picture never changes under its identifier.
    if (!isDuplicateKey(error)) throw error;
  }
}

const emptied = () => {
  const now = Date.now();
  return { $set: { deletedAt: now, body: "", title: "", images: [] as string[], expiresAt: expiry(now) } };
};

export async function deleteChat(uid: string, id: string): Promise<void> {
  await chats().updateOne({ uid, chatId: id, deletedAt: null }, emptied());
  await sweep(uid);
}

export async function clearChats(uid: string): Promise<void> {
  await chats().updateMany({ uid, deletedAt: null }, emptied());
  await sweep(uid);
}

/** The account is gone: nothing stays, not even the marks of deleted conversations. */
export async function removeAllChats(uid: string): Promise<void> {
  await Promise.all([chats().deleteMany({ uid }), pictures().deleteMany({ uid })]);
}

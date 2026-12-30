import { COLLECTIONS } from "../../constants";
import { ensureIndexes } from "../collection";

/** Indexes of the collections that services/collection.ts reads. Safe to run at every start. */
export async function ensureAccountIndexes(): Promise<void> {
  const goesAt = { expireAfterSeconds: 0 };
  await Promise.all([
    ensureIndexes(COLLECTIONS.API_KEYS, [[{ hash: 1 }, { unique: true }], [{ uid: 1 }]]),
    ensureIndexes(COLLECTIONS.ALERT_CHANNELS, [
      [{ uid: 1 }, { unique: true }],
      [{ "rss.secret": 1 }, { sparse: true }],
      [{ "email.stop": 1 }, { sparse: true }],
      [{ "telegram.chatId": 1 }, { sparse: true }],
    ]),
    ensureIndexes(COLLECTIONS.ALERT_EVENTS, [
      [{ dedupeKey: 1 }, { unique: true }],
      [{ id: 1 }, { unique: true }],
      [{ uid: 1, at: -1 }],
      [{ "deliveries.state": 1, "deliveries.nextAt": 1 }],
      [{ at: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 }],
    ]),
    ensureIndexes(COLLECTIONS.DISCORD_LINKS, [
      [{ uid: 1 }, { unique: true }],
      [{ discordId: 1 }, { unique: true }],
    ]),
    ensureIndexes(COLLECTIONS.COUNTERS, [[{ expiresAt: 1 }, goesAt]]),
    ensureIndexes(COLLECTIONS.CHATS, [[{ uid: 1, chatId: 1 }, { unique: true }], [{ uid: 1, activityAt: -1 }], [{ expiresAt: 1 }, goesAt]]),
    ensureIndexes(COLLECTIONS.CHAT_IMAGES, [
      [{ uid: 1, imageId: 1 }, { unique: true }],
      [{ expiresAt: 1 }, goesAt],
    ]),
    ensureIndexes(COLLECTIONS.FEEDBACK, [
      [{ ticketId: 1 }, { unique: true }],
      [{ status: 1, createdAt: -1 }],
      [{ uid: 1 }, { sparse: true }],
    ]),
  ]);
}

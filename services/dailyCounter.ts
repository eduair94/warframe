import { COLLECTIONS } from "../constants";
import { collection, isDuplicateKey } from "./collection";

/**
 * Takes one of `limit` uses of a UTC day, counted in the database so a restart does not forgive them. One update does
 * the check and the count: two calls at once cannot both take the last one.
 */
export async function takeDaily(name: string, limit: number, now = new Date()): Promise<boolean> {
  const _id = `${name}:${now.toISOString().slice(0, 10)}`;
  const counters = collection<{ _id: string; used: number; expiresAt: Date }>(COLLECTIONS.COUNTERS);
  const withRoom = { _id, used: { $lt: limit } };
  try {
    await counters.updateOne(
      withRoom,
      { $inc: { used: 1 }, $setOnInsert: { expiresAt: new Date(now.getTime() + 3 * 24 * 60 * 60_000) } },
      { upsert: true }
    );
    return true;
  } catch (error) {
    if (!isDuplicateKey(error)) throw error;
    // The insert met a row: a full one, or the one that another call made a moment ago. Without the insert it is clear.
    return (await counters.updateOne(withRoom, { $inc: { used: 1 } })).matchedCount === 1;
  }
}

/** Gives back a use that came to nothing. */
export async function returnDaily(name: string, now = new Date()): Promise<void> {
  const counters = collection<{ _id: string; used: number }>(COLLECTIONS.COUNTERS);
  await counters.updateOne({ _id: `${name}:${now.toISOString().slice(0, 10)}`, used: { $gt: 0 } }, { $inc: { used: -1 } });
}

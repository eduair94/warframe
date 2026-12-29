import { COLLECTIONS } from "../constants";
import { collection, isDuplicateKey } from "./collection";

/**
 * Takes one of `limit` uses of a UTC day, counted in the database so a restart does not forgive them. One update does
 * the check and the count: two calls at once cannot both take the last one.
 */
export async function takeDaily(name: string, limit: number, now = new Date()): Promise<boolean> {
  const _id = `${name}:${now.toISOString().slice(0, 10)}`;
  try {
    await collection<{ _id: string; used: number; expiresAt: Date }>(COLLECTIONS.COUNTERS).updateOne(
      { _id, used: { $lt: limit } },
      { $inc: { used: 1 }, $setOnInsert: { expiresAt: new Date(now.getTime() + 3 * 24 * 60 * 60_000) } },
      { upsert: true }
    );
    return true;
  } catch (error) {
    // Full: the filter found no row with room, and the insert met the full one.
    if (isDuplicateKey(error)) return false;
    throw error;
  }
}

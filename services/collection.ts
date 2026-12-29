import type { Collection, Document, IndexSpecification, CreateIndexesOptions } from "mongodb";
import { mongoose } from "../database";

/**
 * A plain driver collection on the connection the app already holds. The account features need atomic updates, unique
 * inserts and projections, which `MongooseServer` does not offer.
 */
export function collection<T extends Document>(name: string): Collection<T> {
  const db = mongoose.connection?.db;
  if (!db) throw new Error("Connection Error");
  return db.collection<T>(name) as unknown as Collection<T>;
}

/** Creates the indexes once at start-up. A failure is logged: the feature still answers, only slower. */
export async function ensureIndexes(name: string, indexes: [IndexSpecification, CreateIndexesOptions?][]): Promise<void> {
  for (const [spec, options] of indexes) {
    await collection(name)
      .createIndex(spec, options ?? {})
      .catch((e: Error) => console.error("[indexes]", name, JSON.stringify(spec), e?.message));
  }
}

export const isDuplicateKey = (error: unknown): boolean => (error as { code?: number } | null)?.code === 11000;

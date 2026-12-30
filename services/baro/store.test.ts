import { describe, expect, it } from '@jest/globals';
import { COLLECTIONS } from '../../constants';
import { Schema, mongoose } from '../../database';
import { mongoBaroStore } from './store';

/** Runs a read on a connection that only notes which collection was asked for. */
async function collectionRead(read: () => Promise<unknown>): Promise<string> {
  const names: string[] = [];
  const db = {
    collection: (name: string) => {
      names.push(name);
      return { find: () => ({ toArray: async () => [] }) };
    },
  };
  // Without a connection mongoose has no `db` at all.
  const connection = mongoose.connection as any;
  connection.db = db;
  await read().finally(() => delete connection.db);
  return names.join();
}

const nameOfModel = (name: string) =>
  mongoose.createConnection().model(name, new Schema({}, { strict: false })).collection.name;

describe('mongoBaroStore', () => {
  it('reads the daily prices where the price sync writes them', async () => {
    const name = await collectionRead(() => mongoBaroStore.histories(['primed_flow']));
    expect(name).toBe('warframe-price-histories');
    expect(name).toBe(nameOfModel(COLLECTIONS.PRICE_HISTORY));
  });

  it('reads the items where the item sync writes them', async () => {
    const name = await collectionRead(() => mongoBaroStore.marketItems(['primed_flow']));
    expect(name).toBe(nameOfModel(COLLECTIONS.ITEMS));
  });
});

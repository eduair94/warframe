import { COLLECTIONS } from '../../constants';
import type { BaroPoint } from '../../app/app/utils/baro-types';
import { collection, modelCollection } from '../collection';
import type { StoredMarket } from './analysis';
import type { StoredVideo } from './videos';
import type { TraderVisit } from './worldState';

export interface MarketItem {
  url_name: string;
  thumb?: string;
  priceUpdate?: Date | string | null;
  market?: StoredMarket | null;
}

/** What BaroService needs kept and read; the tests give it a copy in memory. */
export interface BaroStore {
  visits(): Promise<TraderVisit[]>;
  saveVisit(visit: TraderVisit): Promise<void>;
  videos(since: string): Promise<StoredVideo[]>;
  saveVideos(videos: StoredVideo[]): Promise<void>;
  marketItems(slugs: string[]): Promise<MarketItem[]>;
  histories(slugs: string[]): Promise<Array<{ url_name: string; points?: Array<Partial<BaroPoint>> }>>;
}

type VisitDoc = Omit<TraderVisit, 'date'> & { _id: string };
type VideoDoc = Omit<StoredVideo, 'id'> & { _id: string };

export const mongoBaroStore: BaroStore = {
  async visits() {
    const docs = await collection<VisitDoc>(COLLECTIONS.BARO_VISITS).find({}).toArray();
    return docs.map(({ _id, ...visit }) => ({ date: _id, ...visit }) as TraderVisit);
  },

  async saveVisit({ date, ...visit }) {
    await collection<VisitDoc>(COLLECTIONS.BARO_VISITS).updateOne({ _id: date }, { $set: visit }, { upsert: true });
  },

  async videos(since) {
    const docs = await collection<VideoDoc>(COLLECTIONS.BARO_VIDEOS).find({ publishedAt: { $gte: since } }).toArray();
    return docs.map(({ _id, ...video }) => ({ id: _id, ...video }) as StoredVideo);
  },

  async saveVideos(videos) {
    if (!videos.length) return;
    await collection<VideoDoc>(COLLECTIONS.BARO_VIDEOS).bulkWrite(
      videos.map(({ id, ...video }) => ({ updateOne: { filter: { _id: id }, update: { $set: video }, upsert: true } })),
      { ordered: false }
    );
  },

  async marketItems(slugs) {
    return (await modelCollection(COLLECTIONS.ITEMS)
      .find(
        { url_name: { $in: slugs } },
        {
          projection: {
            _id: 0, url_name: 1, thumb: 1, priceUpdate: 1, 'market.sell': 1, 'market.avg_price': 1, 'market.volume': 1,
            'market.rankPrices.ranks.rank': 1, 'market.rankPrices.ranks.ask': 1, 'market.rankPrices.ranks.avg_price': 1,
            'market.rankPrices.ranks.volume': 1,
          },
        }
      )
      .toArray()) as unknown as MarketItem[];
  },

  async histories(slugs) {
    return (await modelCollection(COLLECTIONS.PRICE_HISTORY)
      .find(
        { url_name: { $in: slugs } },
        { projection: { _id: 0, url_name: 1, 'points.date': 1, 'points.avg_price': 1, 'points.buy': 1, 'points.sell': 1 } }
      )
      .toArray()) as any[];
  },
};

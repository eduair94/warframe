/**
 * The videos about each visit. A few channels publish one every time Baro comes; YouTube gives their latest uploads as
 * a public feed, free and without a key, so the video of the current visit appears on the page by itself.
 */
import type { BaroVideo } from '../../app/app/utils/baro-types';

/** In the order the page prefers them. */
export const BARO_CHANNELS: Array<{ id: string; language: string }> = [
  { id: 'UCnCF4pd2aw6UQMhIxxW3KWQ', language: 'en' }, // Pupsker
  { id: 'UCe5MuuSBSL3-KXr6OQKLH_A', language: 'en' }, // Gaz TTV
  { id: 'UCP8e1KBXS5xxhf4Yy9j_geg', language: 'en' }, // OriginalWickedfun
  { id: 'UCnpUXRvU2wn8kH6ZY7OKwOQ', language: 'es' }, // MISTER GAMER
  { id: 'UCIV_InYBWKkc9ODJh58N2UQ', language: 'en' }, // Hunkpain Gaming
  { id: 'UCCdECDpiwUpkF0HTTzFJquA', language: 'pt' }, // Dan Robson Game
  { id: 'UC8mXu9_InuYrm62jDfxIFWA', language: 'pt' }, // HeizekBR
  { id: 'UCjYIE8Qg2gGqMxlkfZSDULw', language: 'pl' }, // AdikPrimes
  { id: 'UCXeubDV2dwI-V9FO9oiDu3A', language: 'en' }, // LeyzarGamingViews
];

/** As stored: the page does not need the channel's id. */
export interface StoredVideo extends BaroVideo {
  channelId: string;
}

export const feedUrl = (channelId: string): string => `https://www.youtube.com/feeds/videos.xml?channel_id=${channelId}`;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" };
const text = (xml: string): string => xml.replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, name) => ENTITIES[name]).trim();
const tag = (xml: string, name: string): string => new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)?.[1] ?? '';

/** The titles spell the rest of the name in many ways. */
const ABOUT_BARO = /\bbaro\b/i;

export function parseFeed(xml: string, channel: { id: string; language: string }): StoredVideo[] {
  return xml
    .split('<entry>')
    .slice(1)
    .map((entry) => ({
      id: tag(entry, 'yt:videoId'),
      title: text(tag(entry, 'title')),
      channel: text(tag(entry, 'name')),
      channelId: channel.id,
      language: channel.language,
      publishedAt: tag(entry, 'published'),
    }))
    .filter((video) => /^[\w-]{11}$/.test(video.id) && ABOUT_BARO.test(video.title) && Date.parse(video.publishedAt) > 0)
    .map((video) => ({ ...video, publishedAt: new Date(video.publishedAt).toISOString() }));
}

const HOUR_MS = 3_600_000;

/** One video per channel about the visit that started on `date`: published while he was there or just after. */
export function videosOfVisit(videos: StoredVideo[], date: string): BaroVideo[] {
  const start = Date.parse(date);
  const seen = new Set<string>();
  const order = new Map(BARO_CHANNELS.map((channel, index) => [channel.id, index]));
  return videos
    .filter((video) => {
      const at = Date.parse(video.publishedAt);
      return at >= start && at < start + 96 * HOUR_MS;
    })
    .sort((a, b) => a.publishedAt.localeCompare(b.publishedAt))
    .filter((video) => !seen.has(video.channelId) && seen.add(video.channelId))
    .sort((a, b) => (order.get(a.channelId) ?? 99) - (order.get(b.channelId) ?? 99))
    .map(({ id, title, channel, language, publishedAt }) => ({ id, title, channel, language, publishedAt }));
}

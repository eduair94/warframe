import { describe, expect, it } from '@jest/globals';
import { BARO_CHANNELS, parseFeed, videosOfVisit, type StoredVideo } from './videos';

const [first, second] = BARO_CHANNELS;

const entry = (id: string, title: string, published: string) => `<entry>
  <id>yt:video:${id}</id>
  <yt:videoId>${id}</yt:videoId>
  <title>${title}</title>
  <author><name>Pupsker</name></author>
  <published>${published}</published>
 </entry>`;

describe('the feed of a channel', () => {
  it('gives the videos about Baro and leaves the others out', () => {
    const xml = `<feed><title>Pupsker</title>${entry('6OS3Zef3JaA', 'Baro Ki&#39;Teer &amp; Primed Mods', '2026-12-25T15:00:00+00:00')}${entry('aaaaaaaaaaa', 'Barocco music', '2026-12-26T15:00:00+00:00')}</feed>`;
    expect(parseFeed(xml, first)).toEqual([
      {
        id: '6OS3Zef3JaA',
        title: "Baro Ki'Teer & Primed Mods",
        channel: 'Pupsker',
        channelId: first.id,
        language: 'en',
        publishedAt: '2026-12-25T15:00:00.000Z',
      },
    ]);
  });

  it('gives nothing for an id or a date that is not one, or a page that is not a feed', () => {
    const bad = entry('"><script>', 'Baro', '2026-12-25T15:00:00Z') + entry('bbbbbbbbbbb', 'Baro', 'soon');
    expect(parseFeed(`<feed>${bad}</feed>`, first)).toEqual([]);
    expect(parseFeed('<html>', first)).toEqual([]);
  });
});

describe('the videos of a visit', () => {
  const video = (id: string, channelId: string, publishedAt: string): StoredVideo => ({
    id, channelId, publishedAt, title: 'Baro', channel: channelId, language: 'en',
  });

  it('are the first one of each channel from those days, in the order of the channels', () => {
    const found = videosOfVisit(
      [
        video('before', first.id, '2026-12-24T23:00:00.000Z'),
        video('second', second.id, '2026-12-25T15:00:00.000Z'),
        video('later', first.id, '2026-12-27T15:00:00.000Z'),
        video('first', first.id, '2026-12-25T16:00:00.000Z'),
        video('after', second.id, '2026-12-30T16:00:00.000Z'),
      ],
      '2026-12-25'
    );
    expect(found.map((one) => one.id)).toEqual(['first', 'second']);
    expect(found[0]).not.toHaveProperty('channelId');
  });
});

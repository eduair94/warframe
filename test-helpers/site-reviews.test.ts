import { createSiteReviewsReader, parseSiteReviews } from '../app/server/utils/site-reviews';

const review = (id: string, extra: object = {}) => ({
  id,
  rating: 5,
  title: 'Good tool',
  text: 'It has every price.',
  isPending: false,
  language: 'en',
  dates: { publishedDate: '2026-12-01T10:00:00.000Z' },
  consumer: { displayName: 'Tenno' },
  ...extra,
});
const page = (reviews: unknown[], unit: object = {}) => ({
  data: { pageProps: { businessUnit: { trustScore: 4.1, numberOfReviews: 30, ...unit }, reviews } },
});
const notFound = () => Object.assign(new Error('Not found'), { statusCode: 404 });
const settled = () => new Promise((resolve) => setImmediate(resolve));

describe('parseSiteReviews', () => {
  it('keeps bad reviews beside good ones, newest first', () => {
    const parsed = parseSiteReviews(
      page([
        review('a1'),
        review('b2', { rating: 1, title: 'Prices are late', dates: { publishedDate: '2026-12-05T10:00:00.000Z' } }),
      ]),
    );
    expect(parsed).toMatchObject({ score: 4.1, total: 30 });
    expect(parsed!.latest).toEqual([
      { id: 'b2', author: 'Tenno', stars: 1, text: 'Prices are late. It has every price.', date: '2026-12-05T10:00:00.000Z', lang: 'en' },
      { id: 'a1', author: 'Tenno', stars: 5, text: 'Good tool. It has every price.', date: '2026-12-01T10:00:00.000Z', lang: 'en' },
    ]);
  });

  it('does not repeat a title that Trustpilot cut from the text', () => {
    const [only] = parseSiteReviews(page([review('a1', { title: 'It has every…' })]))!.latest;
    expect(only.text).toBe('It has every price.');
  });

  it('leaves out what it cannot read and keeps the rest', () => {
    const parsed = parseSiteReviews(
      page([
        null,
        {},
        review('../evil'),
        review('a1', { isPending: true }),
        review('a2', { rating: 6 }),
        review('a3', { dates: {} }),
        review('a4', { title: '', text: ' ' }),
        review('ok'),
      ]),
    );
    expect(parsed!.latest.map(({ id }) => id)).toEqual(['ok']);
  });

  it('has no score while nobody has written', () => {
    expect(parseSiteReviews(page([], { trustScore: 0, numberOfReviews: 0 }))).toEqual({ score: null, total: 0, latest: [] });
  });

  it('is null for anything that is not a company page', () => {
    for (const payload of [null, 'text', {}, { error: 'down' }, { data: { pageProps: { reviews: [] } } }]) {
      expect(parseSiteReviews(payload)).toBeNull();
    }
  });
});

describe('createSiteReviewsReader', () => {
  let clock = 0;
  const fetchJson = jest.fn();
  const nextRead = async (reader: ReturnType<typeof createSiteReviewsReader>) => {
    clock += 31 * 60_000;
    reader.current();
    await settled();
    return reader.current();
  };
  beforeEach(() => {
    clock = 0;
    fetchJson.mockReset();
  });

  it('answers at once while a slow read is on its way, and asks only once', async () => {
    fetchJson.mockReturnValue(new Promise(() => {}));
    const reader = createSiteReviewsReader(fetchJson, () => clock);
    expect(reader.current()).toBeNull();
    expect(reader.current()).toBeNull();
    await settled();
    expect(fetchJson).toHaveBeenCalledTimes(1);
  });

  it('shows the reviews once read and does not ask again for half an hour', async () => {
    fetchJson.mockResolvedValue(page([review('a1')]));
    const reader = createSiteReviewsReader(fetchJson, () => clock);
    await reader.refresh();
    clock = 29 * 60_000;
    expect(reader.current()!.total).toBe(30);
    await settled();
    expect(fetchJson).toHaveBeenCalledTimes(1);
  });

  it('keeps the last good answer through failures and unreadable answers', async () => {
    fetchJson.mockResolvedValueOnce(page([review('a1')]));
    const reader = createSiteReviewsReader(fetchJson, () => clock);
    await reader.refresh();
    fetchJson.mockRejectedValueOnce(new Error('timeout'));
    expect(await nextRead(reader)).not.toBeNull();
    fetchJson.mockResolvedValueOnce({ error: 'blocked' });
    expect(await nextRead(reader)).not.toBeNull();
    fetchJson.mockImplementationOnce(() => {
      throw new Error('broken');
    });
    expect(await nextRead(reader)).not.toBeNull();
    expect(fetchJson).toHaveBeenCalledTimes(4);
  });

  it('hides a known page only after two "no page" answers in a row', async () => {
    fetchJson.mockResolvedValueOnce(page([review('a1')]));
    const reader = createSiteReviewsReader(fetchJson, () => clock);
    await reader.refresh();
    fetchJson.mockRejectedValueOnce(notFound());
    expect(await nextRead(reader)).not.toBeNull();
    fetchJson.mockRejectedValueOnce(new Error('timeout'));
    expect(await nextRead(reader)).not.toBeNull();
    fetchJson.mockRejectedValueOnce(notFound());
    expect(await nextRead(reader)).not.toBeNull();
    fetchJson.mockRejectedValueOnce(notFound());
    expect(await nextRead(reader)).toBeNull();
  });

  it('turns itself on when the page is created', async () => {
    fetchJson.mockRejectedValueOnce(notFound());
    const reader = createSiteReviewsReader(fetchJson, () => clock);
    await reader.refresh();
    expect(reader.current()).toBeNull();
    fetchJson.mockResolvedValueOnce(page([], { trustScore: 0, numberOfReviews: 0 }));
    expect(await nextRead(reader)).toEqual({ score: null, total: 0, latest: [] });
  });
});

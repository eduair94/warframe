/**
 * `/baro` and `/baro/:slug` over the data of the running site, without Mongo. Reads only; visits and videos stay in memory.
 *   npx ts-node --transpile-only scripts/dev/baro-serve.ts [port] [away|here] [origin]
 * "here" pretends that he arrived three hours ago with the wares of his last known visit.
 * Any other GET is passed on to that site, so the app can run against this address too:
 *   API_INTERNAL_URL=http://127.0.0.1:3598 NUXT_PUBLIC_API_URL=http://localhost:3598 npm run build
 */
import cors from "cors";
import express from "express";
import { existsSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { BaroService, webSources } from "../../services/baro/BaroService";
import history from "../../services/baro/history.json";
import type { BaroStore } from "../../services/baro/store";
import type { StoredVideo } from "../../services/baro/videos";
import { WORLD_STATE_URL, type TraderVisit } from "../../services/baro/worldState";

const [port = "3598", mode = "away", origin = "https://warframe.digitalshopuy.com"] = process.argv.slice(2);
const HOUR = 3_600_000;
const READS_AT_ONCE = 2;
/** The site allows few reads a minute: what was read stays here for the next start. Delete it for fresh prices. */
const KEPT_FILE = join(tmpdir(), "baro-serve.json");

const files: Record<string, any> = existsSync(KEPT_FILE) ? JSON.parse(readFileSync(KEPT_FILE, "utf8")) : {};
async function readOnce(path: string): Promise<any> {
  files[path] ??= await read(path);
  writeFileSync(KEPT_FILE, JSON.stringify(files));
  return files[path];
}

const read = async (path: string): Promise<any> => {
  const answer = await fetch(new URL(path, origin), { signal: AbortSignal.timeout(30_000) });
  if (!answer.ok) throw new Error(`${path} answered ${answer.status}`);
  return answer.json();
};

async function eachOf<T>(list: T[], work: (one: T) => Promise<void>): Promise<void> {
  const left = [...list];
  const next = async (): Promise<void> => {
    for (let one = left.pop(); one; one = left.pop()) await work(one);
  };
  await Promise.all(Array.from({ length: READS_AT_ONCE }, next));
}

let kept: { at: number; items: any[] } | null = null;
async function catalogue(): Promise<any[]> {
  if (!kept || Date.now() - kept.at > HOUR) kept = { at: Date.now(), items: await read("/") };
  return kept.items;
}

const visits = new Map<string, TraderVisit>();
const videos = new Map<string, StoredVideo>();
const points = new Map<string, any[]>();
const store: BaroStore = {
  visits: async () => [...visits.values()].map((visit) => ({ ...visit })),
  saveVisit: async (visit) => void visits.set(visit.date, { ...visit }),
  videos: async (since) => [...videos.values()].filter((video) => video.publishedAt >= since),
  saveVideos: async (found) => found.forEach((video) => videos.set(video.id, video)),
  marketItems: async (slugs) => {
    const wanted = new Set(slugs);
    const items = (await catalogue()).filter((item) => wanted.has(item.url_name));
    // The site's list leaves the ranks out; each order book has them.
    const mods = items.filter((item) => item.tags?.includes("mod") && !item.market.rankPrices);
    await eachOf(mods, async (item) => {
      item.market.rankPrices = (await readOnce(`/orders/${item.url_name}`).catch(() => null))?.rankPrices ?? null;
    });
    return items;
  },
  histories: async (slugs) => {
    const traded = new Set((await catalogue()).map((item) => item.url_name));
    const missing = slugs.filter((slug) => traded.has(slug) && !points.has(slug));
    await eachOf(missing, async (slug) => {
      const history = await readOnce(`/price_history/${slug}`).catch(() => null);
      if (history) points.set(slug, history.points ?? []);
    });
    return slugs.filter((slug) => points.has(slug)).map((slug) => ({ url_name: slug, points: points.get(slug) }));
  },
};

const sources = webSources(catalogue);
if (mode === "here") {
  const last = history.visits.length - 1;
  const arrived = Date.now() - 3 * HOUR;
  const wares = history.items.filter((item: any) => item.path && item.visits.includes(last));
  const read = sources.json;
  sources.json = async (url) =>
    url !== WORLD_STATE_URL
      ? read(url)
      : {
          VoidTraders: [
            {
              Activation: { $date: { $numberLong: String(arrived) } },
              Expiry: { $date: { $numberLong: String(arrived + 48 * HOUR) } },
              Node: "PlutoHUB",
              Manifest: wares.map((item: any) => ({ ItemType: item.path, PrimePrice: item.ducats, RegularPrice: item.credits })),
            },
          ],
        };
}

const baro = new BaroService(sources, store);
const app = express();
app.use(cors());
const timed = (build: (slug: string) => Promise<unknown>) => async (req: express.Request, res: express.Response) => {
  const started = Date.now();
  const answer = await build(String(req.params.slug ?? ""));
  console.log(`${req.path} ${Date.now() - started} ms, ${JSON.stringify(answer).length} bytes`);
  res.json(answer);
};
app.get("/baro", timed(() => baro.board()));
app.get("/baro/:slug", timed((slug) => baro.item(slug)));
app.get(/.*/, async (req, res) => {
  const answer = await fetch(new URL(req.originalUrl, origin), { signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (!answer) return res.status(502).json({ error: `${origin} did not answer` });
  res.status(answer.status).type(answer.headers.get("content-type") ?? "application/json");
  return res.send(Buffer.from(await answer.arrayBuffer()));
});
app.listen(Number(port), "127.0.0.1", () => console.log(`http://127.0.0.1:${port} (${mode}) reads ${origin}`));

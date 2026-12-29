/**
 * The public API and the MCP server over the data of a running site, without Mongo or sign-in. Reads only.
 *   npx ts-node --transpile-only scripts/dev/public-api-serve.ts [port] [origin]
 * The key "tenno_" + 40 times "r" reads; nothing here can write.
 * Any other GET is passed on to that site, so the app can run against this address too:
 *   NUXT_PUBLIC_API_URL=http://localhost:3599 npm run build
 */
import cors from "cors";
import express from "express";
import { mountPublicApi } from "../../services/publicApi/routes";
import { SitePages } from "../../services/publicApi/sitePages";
import { LoopbackReads } from "../../services/publicApi/siteReads";

const [port = "3599", origin = "https://warframe.digitalshopuy.com"] = process.argv.slice(2);
const app = express();
app.use(cors(), express.json());
mountPublicApi(app, {
  reads: new LoopbackReads(origin),
  pages: new SitePages(),
  keys: { verify: async (key) => (key === `tenno_${"r".repeat(40)}` ? { uid: "dev", scopes: ["read"] } : null) },
  verifySession: async () => {
    throw new Error("No sign-in here");
  },
  isSupporter: async () => false,
});
app.get(/.*/, async (req, res) => {
  const answer = await fetch(new URL(req.originalUrl, origin), { signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (!answer) return res.status(502).json({ error: `${origin} did not answer` });
  res.status(answer.status).type(answer.headers.get("content-type") ?? "application/json");
  return res.send(Buffer.from(await answer.arrayBuffer()));
});
app.listen(Number(port), "127.0.0.1", () => console.log(`http://127.0.0.1:${port} reads ${origin}`));

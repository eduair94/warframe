/**
 * The public API and the MCP server over the data of a running site, without Mongo or sign-in. Reads only.
 *   npx ts-node --transpile-only scripts/dev/public-api-serve.ts [port] [origin]
 * The key "tenno_" + 40 times "r" reads; nothing here can write.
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
});
app.listen(Number(port), "127.0.0.1", () => console.log(`http://127.0.0.1:${port} reads ${origin}`));

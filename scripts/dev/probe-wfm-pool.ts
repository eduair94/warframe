/**
 * Throwaway probe: does api.warframe.market answer through the owner's
 * InstantProxies endpoints with the honest identity?
 *
 * One GET per proxy (small endpoint), HTTP/2 offered, honest UA, no retries.
 * Prints status, latency and whether Cloudflare challenged, then a summary.
 *
 *   ts-node scripts/dev/probe-wfm-pool.ts [count] [concurrency]
 *
 * Credentials come from ~/.secrets/instantproxies.env (never printed).
 */
import fs from "fs";
import os from "os";
import path from "path";
import { Agent, ProxyAgent, request } from "undici";
import { createSocksConnector } from "../../services/SocksConnector";
import { WFM_TLS_OPTIONS, wfmRequestTimeoutMs } from "../../services/UndiciHttpService";
import { isCloudflareChallenge } from "../../services/WfmRateLimiter";
import { wfmRequestHeaders } from "../../services/WfmIdentity";

const URL_UNDER_TEST = "https://api.warframe.market/v2/orders/item/ash_prime_set";

function loadEnv(file: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (!m) continue;
    out[m[1]!] = m[2]!.replace(/^'|'$/g, "");
  }
  return out;
}

function buildProxies(): string[] {
  const env = loadEnv(path.join(os.homedir(), ".secrets", "instantproxies.env"));
  const urls: string[] = [];
  const order = (user?: string, pass?: string, list?: string) => {
    if (!user || !pass || !list) return;
    for (const host of list.split(/[,\s]+/).filter(Boolean)) {
      urls.push(`http://${encodeURIComponent(user)}:${encodeURIComponent(pass)}@${host.replace(/^https?:\/\//, "")}`);
    }
  };
  order(env.INSTANTPROXIES_USER, env.INSTANTPROXIES_PASS,
    [env.INSTANTPROXIES_SEATTLE, env.INSTANTPROXIES_DALLAS, env.INSTANTPROXIES_LONDON].filter(Boolean).join(","));
  order(env.INSTANTPROXIES2_USER, env.INSTANTPROXIES2_PASS, env.INSTANTPROXIES2_LIST);
  return urls;
}

type Result = { proxy: string; status: number | string; ms: number; challenged: boolean };

async function probe(proxy: string): Promise<Result> {
  const t0 = Date.now();
  const agent = proxy.startsWith("socks")
    ? new Agent({ connect: createSocksConnector(proxy, { ...WFM_TLS_OPTIONS }), allowH2: true })
    : new ProxyAgent({
        uri: proxy,
        requestTls: { allowH2: true } as any,
        connect: { timeout: 15_000 } as any,
      } as any);
  try {
    const res = await request(URL_UNDER_TEST, {
      dispatcher: agent,
      headers: wfmRequestHeaders(),
      headersTimeout: wfmRequestTimeoutMs(),
      bodyTimeout: wfmRequestTimeoutMs(),
    });
    const body = await res.body.text().catch(() => "");
    return {
      proxy,
      status: res.statusCode,
      ms: Date.now() - t0,
      challenged: isCloudflareChallenge(res.statusCode, res.headers as Record<string, unknown>, body),
    };
  } catch (error: any) {
    return { proxy, status: error?.code || error?.message || "error", ms: Date.now() - t0, challenged: false };
  } finally {
    await agent.destroy().catch(() => {});
  }
}

async function main() {
  const count = Number(process.argv[2] || 20);
  const concurrency = Number(process.argv[3] || 8);
  /** When > 0: each picked proxy sends this many requests, spaced at `rps`. */
  const soak = Number(process.argv[4] || 0);
  const rps = Number(process.argv[5] || 0.6);
  const all = buildProxies();
  // Spread over both orders instead of draining order 1 first.
  const picked: string[] = [];
  for (let i = 0; picked.length < Math.min(count, all.length) && i < all.length; i++) {
    picked.push(all[Math.floor((i * all.length) / Math.min(count, all.length))]!);
  }
  const label = (p: string) => new URL(p).host;
  console.log(`Probing ${picked.length} proxies, concurrency ${concurrency}, ${URL_UNDER_TEST}\n`);

  const results: Result[] = [];
  let index = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (index < picked.length) {
      const proxy = picked[index++]!;
      for (let n = soak || 1; n > 0; n--) {
        const r = await probe(proxy);
        results.push(r);
        console.log(`${String(r.status).padEnd(6)} ${String(r.ms).padStart(6)}ms ${r.challenged ? "CHALLENGE" : "         "} ${label(proxy)}`);
        if (soak) await new Promise((done) => setTimeout(done, 1000 / rps));
      }
    }
  }));

  const ok = results.filter((r) => r.status === 200);
  const challenged = results.filter((r) => r.challenged);
  const other = results.filter((r) => r.status !== 200 && !r.challenged);
  const ms = ok.map((r) => r.ms).sort((a, b) => a - b);
  const p = (q: number) => (ms.length ? ms[Math.min(ms.length - 1, Math.floor(q * ms.length))] : 0);
  console.log(`\n200: ${ok.length}/${results.length} | challenge: ${challenged.length} | other: ${other.length}` +
    (ms.length ? ` | latency p50 ${p(0.5)}ms p90 ${p(0.9)}ms` : ""));
  if (other.length) console.log("other:", other.map((r) => `${r.status} ${label(r.proxy)}`).join(", "));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

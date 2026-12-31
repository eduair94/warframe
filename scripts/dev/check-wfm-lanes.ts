/**
 * Throwaway check: does UndiciHttpService spread warframe.market requests over
 * the lane pool, and does it come back clean?
 *
 *   WFM_LANE_INSTANTPROXIES=true WFM_LANE_TARGET=3 ts-node scripts/dev/check-wfm-lanes.ts
 *
 * Calls the same endpoint the price sync uses, six times, one at a time.
 */
import { UndiciHttpService } from "../../services/UndiciHttpService";
import { isWfmUrl } from "../../services/WfmRateLimiter";

const ITEMS = ["ash_prime_set", "mag_prime_set", "rhino_prime_set", "trinity_prime_set", "loki_prime_set", "nyx_prime_set"];

async function main() {
  const http = new UndiciHttpService({ maxRetries: 2 });
  for (const item of ITEMS) {
    const url = `https://api.warframe.market/v2/orders/item/${item}`;
    if (!isWfmUrl(url)) throw new Error("not a wfm url");
    const started = Date.now();
    const body: any = await http.get(url);
    const orders = body?.data?.length ?? 0;
    console.log(`${String(Date.now() - started).padStart(6)}ms ${item}: ${orders} orders`);
  }
  console.log("lanes:", JSON.stringify((http as any).wfmPool?.snapshot(), null, 1));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

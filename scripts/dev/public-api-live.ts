/**
 * Runs every read of the public API against a running site and prints size, time and a sample. Reads only.
 *   npx ts-node --transpile-only scripts/dev/public-api-live.ts [origin] [name…]
 */
import { SitePages } from "../../services/publicApi/sitePages";
import { LoopbackReads } from "../../services/publicApi/siteReads";
import { readParams } from "../../services/publicApi/params";
import { REGISTRY } from "../../services/publicApi/registry";

const [origin = "https://warframe.digitalshopuy.com", ...only] = process.argv.slice(2);
const account = {
  alerts: async () => [{ url_name: "ash_prime_set", item_name: "Ash Prime Set", below: 50, above: null, nearLowest: false }],
  vault: async () => [{ url_name: "ash_prime_set", item_name: "Ash Prime Set", qty: 2, cost: 40 }],
  setAlert: async () => undefined,
  deleteAlert: async () => true,
};

async function main() {
  const context = { reads: new LoopbackReads(origin), pages: new SitePages(), account };
  let failed = 0;
  for (const read of REGISTRY.filter((one) => !only.length || only.includes(one.name))) {
    const sent = Object.fromEntries(
      Object.entries(read.params)
        .filter(([, one]) => one.required)
        .map(([name, one]) => [name, one.example])
    );
    if (read.name === "set_alert") sent.below = 50;
    const start = Date.now();
    try {
      const text = JSON.stringify(await read.run(context, readParams(read.params, sent)));
      console.log(`ok   ${read.name} ${text.length} chars ${Date.now() - start} ms\n     ${text.slice(0, only.length ? 4000 : 420)}`);
    } catch (error) {
      failed += 1;
      console.log(`FAIL ${read.name} ${JSON.stringify(sent)}: ${(error as Error).stack}`);
    }
  }
  process.exit(failed ? 1 : 0);
}
void main();

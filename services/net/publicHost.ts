import { lookup as dnsLookup, type LookupAddress } from "dns";
import { Agent, request } from "https";
import { BlockList, isIP, type LookupFunction } from "net";

/**
 * Calls to an address that a user typed. Checking the text is not enough: a public name can resolve to an internal
 * machine, so the agent checks the address at the moment it connects.
 */
const BLOCKED = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3],
] as const)
  BLOCKED.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [
  // The first four wrap an IPv4 address: compatible, NAT64 (two prefixes) and 6to4.
  ["::", 96],
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["2002::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["fec0::", 10],
  ["ff00::", 8],
] as const)
  BLOCKED.addSubnet(net, prefix, "ipv6");

/** `BlockList` applies the IPv4 rules to an IPv6 address that wraps one (`::ffff:10.0.0.1`). */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  return family !== 0 && !BLOCKED.check(address, family === 6 ? "ipv6" : "ipv4");
}

/** Resolves a name and fails when ANY of its addresses is internal. */
export const publicLookup: LookupFunction = (hostname, options, done) => {
  const callback = done as (error: Error | null, address: string | LookupAddress[], family?: number) => void;
  dnsLookup(hostname, { ...options, all: true }, (error, found) => {
    if (error) return callback(error, "", 0);
    const addresses = found as unknown as LookupAddress[];
    const first = addresses[0];
    if (!first || addresses.some((one) => !isPublicAddress(one.address))) return callback(new Error("The address is not public"), "", 0);
    if (options.all) return callback(null, addresses);
    callback(null, first.address, first.family);
  });
};

/** A literal IP does not go through `lookup`: check the text with `publicHttpsProblem` first. */
const publicOnlyAgent = new Agent({ lookup: publicLookup } as any);

/** Why this address cannot be called, or null. */
export function publicHttpsProblem(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return "That is not a web address.";
  }
  if (url.protocol !== "https:") return "The address must start with https://.";
  if (url.username || url.password) return "The address must not carry a user or a password.";
  // `localhost.` with a final dot is the same host.
  const host = url.hostname.toLowerCase().replace(/\.+$/, "");
  if (host.startsWith("[")) return "Use a name, not an IPv6 address.";
  if (host === "localhost" || /\.(local|internal|localhost)$/.test(host) || !host.includes(".")) return "That host is not public.";
  if (isIP(host) && !isPublicAddress(host)) return "That address is not public.";
  return null;
}

/** POST to an address of a user. A redirect is not followed: a 307 to `http://127.0.0.1` would avoid every check. */
export async function postToPublicUrl(
  url: string,
  body: string,
  headers: Record<string, string>,
  timeoutMs = 10_000
): Promise<{ ok: boolean; status: number }> {
  const problem = publicHttpsProblem(url);
  if (problem) throw new Error(problem);
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      {
        method: "POST",
        agent: publicOnlyAgent,
        headers: { "content-type": "application/json", ...headers, "content-length": String(Buffer.byteLength(body)) },
        signal: AbortSignal.timeout(timeoutMs),
      },
      (res) => {
        const status = res.statusCode ?? 0;
        // Only the status matters.
        res.destroy();
        resolve({ ok: status >= 200 && status < 300, status });
      }
    );
    req.on("error", reject);
    req.end(body);
  });
}

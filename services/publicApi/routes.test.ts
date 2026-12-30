import { afterAll, beforeAll, describe, expect, it, jest } from "@jest/globals";
import express from "express";
import type { AddressInfo } from "net";
import type { Server } from "http";
import { LIMITS, mountPublicApi } from "./routes";
import { SitePages } from "./sitePages";

const setAlert = jest.fn(async (_alert: unknown) => undefined);
jest.mock("../account/AccountStore", () => ({
  AccountStore: class {
    setAlert = (alert: unknown) => setAlert(alert);
    alerts = async () => [];
  },
}));

const READ = `tenno_${"r".repeat(40)}`;
const WRITE = `tenno_${"w".repeat(40)}`;
/** Of one account each, for the test that uses up a minute of calls. */
const BUSY = `tenno_${"b".repeat(40)}`;
const BUSY_SUPPORTER = `tenno_${"s".repeat(40)}`;
const items = [{ item_name: "Ash Prime Set", url_name: "ash_prime_set", tags: [], sell: 49, buy: 0, volume: 5 }];
let server: Server;
let base = "";
let failing: Error | null = null;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  mountPublicApi(app, {
    reads: {
      get: async (path: string) => {
        if (failing) throw failing;
        return (
          path === "/market_analytics"
            ? { items, meta: {} }
            : path === "/health"
              ? {}
              : { weapons: [], rows: [], relics: [], sets: [], sell: [], buy: [] }
        ) as any;
      },
    },
    pages: new SitePages(() => []),
    keys: {
      verify: async (key: string) => {
        if (key === BUSY || key === BUSY_SUPPORTER) return { uid: key === BUSY ? "busy" : "supporter", scopes: ["read"] };
        return key === READ
          ? { uid: "reader", scopes: ["read"] }
          : key === WRITE
            ? { uid: "writer", scopes: ["read", "alerts:write"] }
            : null;
      },
    },
    verifySession: async (token: string) => {
      if (token !== "good-session") throw new Error("bad");
      return { uid: "person" } as any;
    },
    isSupporter: async (uid: string) => uid === "supporter",
  });
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(
  () =>
    new Promise((resolve) => {
      server.close(resolve);
    })
);

let visitor = 0;
/** Each call comes from its own address unless one is given, so the tests do not share a limit. */
const call = (path: string, init: { method?: string; headers?: Record<string, string>; body?: unknown } = {}) =>
  fetch(base + path, {
    ...init,
    headers: { "content-type": "application/json", "cf-connecting-ip": `203.0.113.${++visitor}`, ...init.headers },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const tool = (name: string, args = {}) => ({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });

describe("REST", () => {
  it("gives public reads to anybody, never cached by address", async () => {
    const response = await call("/v1/items/ash_prime_set");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(await response.json()).toMatchObject({ price: 49, pageUrl: expect.stringContaining("/set/ash_prime_set") });
  });

  it("asks a visitor for a key on the rest, and tells where to get it", async () => {
    const response = await call("/v1/relics");
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain("Bearer");
    expect(await response.json()).toMatchObject({ error: { code: "key_required", message: expect.stringContaining("/developers") } });
  });

  it("takes a key in either header, and a session of the site", async () => {
    expect((await call("/v1/relics", { headers: bearer(READ) })).status).toBe(200);
    expect((await call("/v1/relics", { headers: { "x-api-key": READ } })).status).toBe(200);
    expect((await call("/v1/relics", { headers: bearer("good-session") })).status).toBe(200);
  });

  it("refuses a wrong credential even on a public read, and a key in the address", async () => {
    expect((await call("/v1/items/ash_prime_set", { headers: bearer(`tenno_${"x".repeat(40)}`) })).status).toBe(401);
    expect((await call("/v1/items/ash_prime_set", { headers: bearer("old-session") })).status).toBe(401);
    expect((await call(`/v1/relics?key=${READ}`)).status).toBe(401);
  });

  it("writes only with a key that has the scope", async () => {
    const init = { method: "PUT", body: { below: 40 } };
    expect((await call("/v1/me/alerts/ash_prime_set", init)).status).toBe(401);
    expect((await call("/v1/me/alerts/ash_prime_set", { ...init, headers: bearer(READ) })).status).toBe(403);
    expect((await call("/v1/me/alerts/ash_prime_set", { ...init, headers: bearer("good-session") })).status).toBe(403);
    expect(setAlert).not.toHaveBeenCalled();
    expect((await call("/v1/me/alerts/ash_prime_set", { ...init, headers: bearer(WRITE) })).status).toBe(200);
    expect(setAlert).toHaveBeenCalledWith({
      url_name: "ash_prime_set",
      item_name: "Ash Prime Set",
      below: 40,
      above: null,
      nearLowest: false,
    });
  });

  it("answers mistakes with their status", async () => {
    expect((await call("/v1/items/nothing_like_it")).status).toBe(404);
    expect((await call("/v1/search")).status).toBe(400);
    expect((await call("/v1/search?q=ash&nope=1")).status).toBe(400);
    expect((await call("/v1/nope")).status).toBe(404);
  });

  it("does not tell a caller what broke inside", async () => {
    failing = new Error("mongodb://secret");
    const response = await call("/v1/items/ash_prime_set");
    failing = null;
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("secret");
  });

  it("limits a visitor by address, whatever X-Forwarded-For says", async () => {
    const statuses: number[] = [];
    for (let n = 0; n <= LIMITS.visitor.perMinute; n++) {
      statuses.push(
        (await call("/v1/status", { headers: { "cf-connecting-ip": "198.51.100.7", "x-forwarded-for": `10.0.0.${n}` } })).status
      );
    }
    expect(statuses.pop()).toBe(429);
    expect(new Set(statuses)).toEqual(new Set([200]));
  });

  it("gives the key of a supporter more calls than the key of another account", async () => {
    const spend = async (token: string) => {
      const answers = await Promise.all(
        Array.from({ length: LIMITS.account.perMinute + 1 }, () => call("/v1/status", { headers: bearer(token) }))
      );
      return answers.filter((one) => one.status === 429).length;
    };
    expect(await spend(BUSY)).toBeGreaterThan(0);
    expect(await spend(BUSY_SUPPORTER)).toBe(0);
  });
});

describe("an address that many people share", () => {
  it("answers bad keys with 401, and they never stop the others", async () => {
    const from = (address: string, key: string) =>
      fetch(`${base}/v1/status`, { headers: { "X-API-Key": key, "CF-Connecting-IP": address } }).then((answer) => answer.status);
    // The minute stands still, so the count cannot start again halfway.
    const clock = jest.spyOn(Date, "now").mockReturnValue(Date.now());
    for (let turn = 0; turn < 12; turn++)
      expect(await Promise.all(Array.from({ length: 10 }, () => from("203.0.113.77", "tenno_wrong")))).toEqual(Array(10).fill(401));
    expect(await from("203.0.113.77", READ)).toBe(200);
    const visitor = await fetch(`${base}/v1/status`, { headers: { "CF-Connecting-IP": "203.0.113.77" } });
    expect(visitor.status).toBe(200);
    clock.mockRestore();
  }, 30_000);
});

describe("MCP over HTTP", () => {
  it("lets a visitor try every read, and nothing of an account", async () => {
    const names = (
      await (await call("/mcp", { method: "POST", body: { jsonrpc: "2.0", id: 1, method: "tools/list" } })).json()
    ).result.tools.map((one: any) => one.name);
    expect(names).toContain("list_relics");
    expect(names).not.toContain("list_my_alerts");
  });

  it("reads but never writes with a key in the address or with a session", async () => {
    const list = async (path: string, headers = {}) =>
      (
        await (await call(path, { method: "POST", headers, body: { jsonrpc: "2.0", id: 1, method: "tools/list" } })).json()
      ).result.tools.map((one: any) => one.name);
    expect(await list(`/mcp?key=${WRITE}`)).toContain("list_my_alerts");
    expect(await list(`/mcp?key=${WRITE}`)).not.toContain("set_alert");
    expect(await list("/mcp", bearer("good-session"))).not.toContain("set_alert");
    expect(await list("/mcp", bearer(WRITE))).toContain("set_alert");
  });

  it("answers a notification with 202 and other verbs with 405", async () => {
    expect((await call("/mcp", { method: "POST", body: { jsonrpc: "2.0", method: "notifications/initialized" } })).status).toBe(202);
    const response = await call("/mcp");
    expect(response.status).toBe(405);
    expect(response.headers.get("allow")).toBe("POST");
  });

  it("refuses a body that is too long", async () => {
    expect(
      (await call("/mcp", { method: "POST", body: { jsonrpc: "2.0", id: 1, method: "ping", params: { x: "x".repeat(70_000) } } })).status
    ).toBe(413);
  });

  it("ends the taste of a visitor with the way to an account", async () => {
    const batch = Array.from({ length: 5 }, () => tool("market_status"));
    const headers = { "cf-connecting-ip": "198.51.100.8" };
    let last = "";
    for (let n = 0; n < 5; n++) last = JSON.stringify(await (await call("/mcp", { method: "POST", headers, body: batch })).json());
    expect(last).toMatch(/Too many calls in one minute/);
  });
});

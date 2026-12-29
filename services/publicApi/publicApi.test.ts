import { describe, expect, it } from "@jest/globals";
import { readFileSync } from "fs";
import { evalFlip } from "../../app/app/composables/useEndoValue";
import { useRelicValue } from "../../app/app/composables/useRelicValue";
import { flipRow } from "./endoFlips";
import { CallLimit, callerAddress, FixedWindow } from "./limits";
import { findRows, resolveRow, sortBy } from "./market";
import { describeTools, handleRpc, MAX_BATCH, type RpcCaller } from "./mcp";
import { openApi } from "./openapi";
import { inputSchema, readParams, type Params } from "./params";
import { REGISTRY, rivenStats } from "./registry";
import { relicValue } from "./relicValue";
import { toModelText, withPageUrls } from "./shape";
import { SitePages } from "./sitePages";

const row = (item_name: string, extra: object = {}): any => ({
  item_name,
  url_name: item_name.toLowerCase().replace(/ /g, "_"),
  tags: [],
  sell: 10,
  buy: 8,
  volume: 20,
  avg_price: 9,
  vaulted: null,
  ducats: 0,
  change7d: 5,
  ...extra,
});
const MARKET = [
  row("Ash Prime Set", { tags: ["set", "prime"], sell: 49, volume: 137 }),
  row("Ash Prime Systems", { ducats: 65, sell: 5 }),
  row("Blind Rage", { sell: 0, buy: 0, volume: 0, change7d: null }),
  row("Axi A1 Relic", { vaulted: true, change7d: -30 }),
];
const RELIC = {
  relicName: "Axi A1",
  url_name: "axi_a1_relic",
  tier: "Axi",
  vaulted: true,
  resurgence: false,
  relic: { sell: 25, buy: 0, volume: 3, avgPrice: 20 },
  rewards: [
    {
      item_name: "Akstiletto Prime Barrel",
      url_name: "akstiletto_prime_barrel",
      rarity: "Uncommon",
      chance: 25.33,
      price: 14,
      avgPrice: 12,
      volume: 28,
    },
    { item_name: "Nikana Prime Blade", url_name: "nikana_prime_blade", rarity: "Rare", chance: 2, price: 40, avgPrice: 0, volume: 5 },
    { item_name: "Forma Blueprint", rarity: "Common", chance: 25.33, price: 0, avgPrice: 0, volume: 0 },
  ],
};
/** What the site's own routes answer, with the player data they carry. */
const ROUTES: Record<string, any> = {
  "/market_analytics": { items: MARKET, meta: { generatedAt: "2026-12-29T00:00:00.000Z" } },
  "/riven_weapons": {
    weapons: [
      {
        item_name: "Rubico",
        url_name: "rubico",
        group: "primary",
        riven_type: "rifle",
        disposition: 1.2,
        auctionCount: 100,
        minBuyout: 20,
      },
    ],
  },
  "/missions": { rows: [{ slug: "ceres-draco", location: "Draco", planet: "Ceres", gameMode: "Survival", bestValue: 3.21 }] },
  "/mission/ceres-draco": { rotations: [{ rotation: "A", value: 2, rewards: [{ itemName: "400 Endo", chance: 50, price: 0 }] }] },
  "/i18n/items/es": { map: { blind_rage: "Furia ciega" } },
  "/relics_ev": { relics: [RELIC] },
  "/sets_comparison": {
    sets: [
      {
        ...row("Ash Prime Set"),
        partsCount: 4,
        missingParts: 0,
        set: { sell: 49, volume: 137 },
        byParts: { sell: 40 },
        acquire: { save: 9 },
      },
    ],
  },
  "/set_full/ash_prime_set": {
    parts: [
      {
        ...row("Ash Prime Systems"),
        quantity_for_set: 2,
        market: { sell: 5, buy: 2, avg_price: 4, volume: 9, topOrders: [{ user: "SecretPlayer" }] },
      },
    ],
    meta: {},
  },
  "/orders/ash_prime_set": {
    sell: [{ price: 49, quantity: 3, orders: 2, user: "SecretPlayer" }],
    buy: [],
    rankPrices: { ranks: [{ rank: 0, ask: 14, bid: 12, askUser: "SecretPlayer" }] },
    updatedAt: "2026-12-29T00:01:00.000Z",
  },
  "/price_history/ash_prime_set": {
    trend: { direction: "up", changePercent: 3.333 },
    points: [{ date: "2026-12-28", avg_price: 44.44, sell: 45, buy: 40, volume: 9 }],
  },
  "/drops/item/Ash%20Prime%20Set": { missions: [], relics: [{ relicName: "Axi A1", chance: 2, rarity: "Rare", farmNodes: [] }] },
  "/endo_flip": { mods: [] },
  "/riven_value/rubico": { items: [] },
  "/foundry/catalogue": {
    items: [
      { name: "Acceltra", category: "primary", masteryReq: 8, components: [{ name: "ConcentratedGas", itemCount: 200, resource: true }] },
    ],
  },
  "/health": { prices_updated_at: "x", prices_age_s: 3, prices_sync: { state: "ok" } },
};
const reads = {
  get: async (path: string) => {
    if (!ROUTES[path]) throw new Error(`no route ${path}`);
    return ROUTES[path];
  },
};
const pages = new SitePages(() => [
  {
    path: "/guides/forma",
    kind: "guide",
    title: "How to farm Forma",
    updated: null,
    text: `Open relics.\n\n${"Forma ".repeat(1400)}\n\n${"More ".repeat(200)}`,
  },
  { path: "/faq", kind: "faq", title: "Questions", updated: null, text: "Forma once." },
]);
const account: any = {
  alerts: async () => [],
  vault: async () => [
    { ...row("Ash Prime Set"), qty: 2, note: "mine" },
    { ...row("Blind Rage"), qty: 1 },
  ],
  setAlert: async () => undefined,
  deleteAlert: async () => true,
};
const context = { reads: reads as any, pages, account };
const read = (name: string) => REGISTRY.find((one) => one.name === name)!;
const run = (name: string, sent: object = {}): Promise<any> =>
  read(name).run(context, readParams(read(name).params, sent as any)) as Promise<any>;
const EXAMPLES: Record<string, object> = {
  get_mission: { slug: "ceres-draco" },
  get_item_depth: { slug: "ash_prime_set" },
  get_item_drops: { slug: "ash_prime_set" },
  set_alert: { slug: "ash_prime_set", below: 5 },
};
const example = (name: string): any => ({
  ...Object.fromEntries(
    Object.entries(read(name).params)
      .filter(([, one]) => one.required)
      .map(([key, one]) => [key, one.example])
  ),
  ...EXAMPLES[name],
});

describe("registry", () => {
  it("has unique names and addresses, and every path argument is declared", () => {
    expect(new Set(REGISTRY.map((one) => one.name)).size).toBe(REGISTRY.length);
    expect(new Set(REGISTRY.map((one) => `${one.method} ${one.path}`)).size).toBe(REGISTRY.length);
    for (const one of REGISTRY) {
      const inPath = [...one.path.matchAll(/\{(\w+)\}/g)].map((match) => match[1]);
      expect(Object.keys(one.params).filter((name) => one.params[name].path)).toEqual(inPath);
    }
  });

  it("only changes data through reads marked as writes", () => {
    for (const one of REGISTRY) expect(one.method === "GET").toBe(one.access !== "write");
  });

  it.each(REGISTRY.map((one) => one.name))("%s answers and gives away no player and no private note", async (name) => {
    const text = JSON.stringify(await run(name, example(name)));
    expect(text).not.toMatch(/SecretPlayer|askUser|topOrders|"note"/);
  });

  it("puts the page of each record", async () => {
    const { items } = await run("list_items");
    expect(items.find((one: any) => one.slug === "ash_prime_set").page).toBe("/set/ash_prime_set");
    expect(items.find((one: any) => one.slug === "axi_a1_relic").page).toBe("/relic/axi_a1_relic");
    expect(items.find((one: any) => one.slug === "blind_rage").page).toBe("/?q=Blind%20Rage");
  });

  it("answers no price as null, never as 0", async () => {
    expect(await run("get_item", { slug: "blind_rage" }).catch((error) => error)).toMatchObject({ price: null, buyOffer: null });
    expect(await run("get_my_vault")).toMatchObject({ totalValue: 98, withoutPrice: 1 });
  });

  it("finds a name written in another language", async () => {
    const { items } = await run("search", { q: "furia", lang: "es" });
    expect(items[0]).toMatchObject({ name: "Blind Rage", localName: "Furia ciega" });
  });

  it("filters and orders the market, with what has no value at the end", async () => {
    const { items, total } = await run("list_items", { sort: "change_week", order: "asc" });
    expect(total).toBe(4);
    expect(items.map((one: any) => one.slug)).toEqual(["axi_a1_relic", "ash_prime_set", "ash_prime_systems", "blind_rage"]);
    expect((await run("list_items", { tag: "set" })).total).toBe(1);
    expect((await run("list_items", { vaulted: "true" })).total).toBe(1);
  });

  it("asks for a level before it creates an alert", async () => {
    await expect(run("set_alert", { slug: "ash_prime_set" })).rejects.toMatchObject({ status: 400 });
  });

  it("reads a riven sample without the listings themselves", () => {
    const one = (buyout_price: number, more = {}) => ({
      buyout_price,
      visible: true,
      owner: { ingame_name: "SecretPlayer" },
      item: {
        attributes: [
          { url_name: "multishot", positive: true },
          { url_name: "zoom", positive: false },
        ],
      },
      ...more,
    });
    const stats = rivenStats([one(10), one(20), one(30), one(40), one(50), one(999, { closed: true }), one(0)]);
    expect(stats.askPrice).toMatchObject({ lowest: 10, median: 30, highest: 50 });
    expect(stats.medianAskByPositiveStat).toEqual([{ stat: "multishot", listed: 5, medianAsk: 30 }]);
  });
});

describe("numbers are the ones of the pages", () => {
  it("relic value", () => {
    // The page takes an unknown name as Intact, so its own spelling matters here.
    for (const [refinement, onPage] of [
      ["intact", "Intact"],
      ["radiant", "Radiant"],
    ] as const) {
      expect(relicValue(RELIC.rewards, refinement)).toBeCloseTo(useRelicValue(onPage).ev(RELIC as any), 6);
    }
  });

  it("Endo flips", () => {
    const mod: any = {
      ...row("Serration"),
      flip: {
        rarity: "uncommon",
        maxRank: 10,
        maxed: { volume: 9 },
        ranks: [
          { rank: 0, ask: 5 },
          { rank: 3, ask: 6 },
          { rank: 8, ask: 0, bid: 3 },
          { rank: 10, ask: 60 },
        ],
      },
    };
    const { best } = evalFlip(mod);
    expect(flipRow(mod)).toMatchObject({
      buyRank: best!.rank,
      buyAt: best!.buyIn,
      endo: best!.endoToFinish,
      credits: best!.creditsToFinish,
      profit: best!.profit,
    });
    expect(flipRow({ ...mod, url_name: "xata" })).toBeNull();
    expect(
      flipRow({
        ...mod,
        flip: {
          ...mod.flip,
          ranks: [
            { rank: 0, ask: 70 },
            { rank: 10, ask: 60 },
          ],
        },
      })
    ).toBeNull();
  });
});

describe("names", () => {
  it("takes a slug, a name, and the name of a set without Set", () => {
    expect(resolveRow(MARKET, "ash_prime_set").url_name).toBe("ash_prime_set");
    expect(resolveRow(MARKET, "Blind Rage").url_name).toBe("blind_rage");
    expect(resolveRow(MARKET, "Ash Prime").url_name).toBe("ash_prime_set");
    expect(resolveRow(MARKET, "axi a1").url_name).toBe("axi_a1_relic");
  });

  it("never guesses: a near miss is an error with the candidates", () => {
    expect(() => resolveRow(MARKET, "ash pri")).toThrow(/Did you mean: Ash Prime Set \(ash_prime_set\)/);
  });

  it("needs every word", () => {
    expect(findRows(MARKET, "ash sys").map((one) => one.url_name)).toEqual(["ash_prime_systems"]);
    expect(findRows(MARKET, "ash zzz")).toEqual([]);
    expect(findRows(MARKET, "  ")).toEqual([]);
  });

  it("sorts what has no number last in both directions", () => {
    const list = [{ v: null }, { v: 2 }, { v: 1 }];
    expect(sortBy(list, (one) => one.v, "asc").map((one) => one.v)).toEqual([1, 2, null]);
    expect(sortBy(list, (one) => one.v, "desc").map((one) => one.v)).toEqual([2, 1, null]);
  });
});

describe("arguments", () => {
  const params: Params = {
    q: { type: "string", description: "", required: true },
    n: { type: "integer", description: "", default: 5, minimum: 1, maximum: 9 },
    on: { type: "boolean", description: "" },
    k: { type: "string", description: "", enum: ["a", "b"] },
  };

  it("converts text, fills defaults and takes the other names of a search", () => {
    expect(readParams(params, { query: " ash ", n: "7", on: "false" })).toEqual({ q: "ash", n: 7, on: false });
    expect(readParams(params, { q: "x" })).toEqual({ q: "x", n: 5 });
  });

  it.each([
    [{}, /"q" is required/],
    [{ q: "x", nope: 1 }, /Unknown argument "nope"/],
    [{ q: "x", n: 0 }, /at least 1/],
    [{ q: "x", n: 10 }, /at most 9/],
    [{ q: "x", n: 1.5 }, /whole number/],
    [{ q: "x", k: "c" }, /one of: a, b/],
    [{ q: { $gt: "" } }, /must be text/],
    [{ q: "x", on: "si" }, /true or false/],
  ])("refuses %j", (sent, message) => {
    expect(() => readParams(params, sent as any)).toThrow(message as RegExp);
  });

  it("describes them for MCP", () => {
    expect(inputSchema(params)).toMatchObject({ type: "object", required: ["q"], additionalProperties: false });
  });
});

describe("limits", () => {
  it("counts by window and does not count a refused call", () => {
    const window = new FixedWindow(2, 1000);
    expect([window.take("a", 0), window.take("a", 1), window.take("a", 2), window.take("b", 2), window.take("a", 1000)]).toEqual([
      1, 0, -1, 1, 1,
    ]);
  });

  it("does not spend the day on a burst that was refused", () => {
    const limit = new CallLimit(1, 2);
    expect(limit.take("a", 0).ok).toBe(true);
    expect(limit.take("a", 1)).toMatchObject({ ok: false, which: "minute", left: 1 });
    expect(limit.take("a", 60_000).ok).toBe(true);
    expect(limit.take("a", 120_000)).toMatchObject({ ok: false, which: "day" });
  });

  it("trusts the address of Cloudflare, not one the caller wrote, and joins an IPv6 home", () => {
    const from = (headers: object) => callerAddress({ headers: headers as any, socket: { remoteAddress: "10.0.0.1" } });
    expect(from({ "cf-connecting-ip": "1.2.3.4", "x-forwarded-for": "9.9.9.9" })).toBe("1.2.3.4");
    expect(from({ "x-forwarded-for": "9.9.9.9" })).toBe("10.0.0.1");
    expect(from({ "cf-connecting-ip": "2001:db8:1:2:aaaa::1" })).toBe(from({ "cf-connecting-ip": "2001:0db8:1:2:bbbb:0:0:9" }));
    expect(from({ "cf-connecting-ip": "2001:db8::1" })).toBe("2001:db8:0:0::/64");
  });
});

describe("answers", () => {
  it("turns page into an absolute address at any depth", () => {
    expect(withPageUrls({ page: "/set/x", items: [{ page: "/faq" }], date: null }, "https://s")).toEqual({
      pageUrl: "https://s/set/x",
      items: [{ pageUrl: "https://s/faq" }],
      date: null,
    });
  });

  it("cuts a long list into valid JSON and says so", () => {
    const text = toModelText({ total: 500, items: Array.from({ length: 500 }, (_, n) => ({ n, name: "x".repeat(60) })) }, 4000);
    expect(text.length).toBeLessThanOrEqual(4000);
    const value = JSON.parse(text);
    expect(value.total).toBe(500);
    expect(value.shortened).toMatch(/entries left out/);
  });

  it("cuts one long text too", () => {
    const text = toModelText({ text: "y".repeat(90_000) });
    expect(text.length).toBeLessThanOrEqual(24_000);
    expect(JSON.parse(text).shortened).toBeTruthy();
  });

  it("finds a guide by its words and reads it in parts", () => {
    expect(pages.search("farm forma", 5)[0].path).toBe("/guides/forma");
    expect(pages.read("https://site/guides/forma/?x=1", 1)).toMatchObject({ parts: 2 });
    expect(() => pages.read("/guides/forma", 9)).toThrow(/2 parts/);
    expect(() => pages.read("/etc/passwd", 1)).toThrow(/no written page/);
  });

  it("documents every read in OpenAPI", () => {
    const { paths } = openApi() as any;
    for (const one of REGISTRY) expect(paths[`/v1${one.path}`][one.method.toLowerCase()].operationId).toBe(one.name);
    expect(paths["/v1/me/alerts/{slug}"].put.requestBody.content["application/json"].schema.properties).toHaveProperty("below");
  });
});

describe("MCP", () => {
  const caller = (more: Partial<RpcCaller> = {}): RpcCaller => ({
    context,
    canUse: ({ access }) => access === "public" || access === "key",
    spend: () => null,
    ...more,
  });
  const rpc = (method: string, params?: object, who = caller()): Promise<any> =>
    handleRpc({ jsonrpc: "2.0", id: 1, method, params }, who) as Promise<any>;

  it("starts with the version asked for, or its newest", async () => {
    expect((await rpc("initialize", { protocolVersion: "2025-03-26" })).result.protocolVersion).toBe("2025-03-26");
    const { result } = await rpc("initialize", { protocolVersion: "2099-01-01" });
    expect(result).toMatchObject({ protocolVersion: "2025-11-25", capabilities: { tools: {} } });
    expect(result.instructions).toContain("search");
  });

  it("lists only what the caller can use, with a short list inside", async () => {
    const names = (await rpc("tools/list")).result.tools.map((one: any) => one.name);
    expect(names).toContain("list_relics");
    expect(names).not.toContain("set_alert");
    expect(names).not.toContain("get_my_vault");
    const core = describeTools(() => true).filter((one) => (one as any)._meta?.core);
    expect(core.length).toBeGreaterThan(5);
    expect(core.length).toBeLessThan(16);
  });

  it("runs a tool and links the page", async () => {
    const { result } = await rpc("tools/call", { name: "get_item", arguments: { slug: "Ash Prime" } });
    expect(result.isError).toBeUndefined();
    expect(JSON.parse(result.content[0].text)).toMatchObject({
      price: 49,
      pageUrl: expect.stringMatching(/^https:\/\/.+\/set\/ash_prime_set$/),
    });
  });

  it("answers a mistake as text that the model can correct", async () => {
    expect((await rpc("tools/call", { name: "get_item", arguments: { item: "x" } })).result).toMatchObject({
      isError: true,
      content: [{ text: expect.stringContaining('Unknown argument "item"') }],
    });
    expect((await rpc("tools/call", { name: "nope" })).result.isError).toBe(true);
    expect((await rpc("tools/call", { name: "set_alert", arguments: { slug: "ash_prime_set", below: 5 } })).result.content[0].text).toMatch(
      /alerts:write/
    );
  });

  it("hides the text of an inner failure", async () => {
    const broken = caller({
      context: {
        ...context,
        reads: {
          get: async () => {
            throw new Error("mongodb://user:secret@host");
          },
        },
      },
    });
    const { result } = await rpc("tools/call", { name: "get_item", arguments: { slug: "x" } }, broken);
    expect(result.isError).toBe(true);
    expect(result.content[0].text).not.toContain("secret");
  });

  it("counts each call of a batch, limits its size and does not answer notifications", async () => {
    let calls = 0;
    const who = caller({ spend: () => (++calls > 1 ? "no more" : null) });
    const call = (id: number) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "market_status" } });
    const answers = (await handleRpc([call(1), call(2), { jsonrpc: "2.0", method: "notifications/initialized" }], who)) as any[];
    expect(answers.map((one) => !!one.result.isError)).toEqual([false, true]);
    expect(await handleRpc(Array(MAX_BATCH + 1).fill(call(1)), who)).toMatchObject({ error: { code: -32600 } });
    expect(await handleRpc({ jsonrpc: "2.0", method: "notifications/initialized" }, who)).toBeNull();
    expect(await handleRpc("x", who)).toMatchObject({ error: { code: -32600 } });
  });
});

describe("Agent Skill and plugin", () => {
  it.each(["skills/warframe-market/SKILL.md", "plugins/warframe-market/skills/warframe-market-connector/SKILL.md"])(
    "%s names only reads that exist",
    (path) => {
      const names = readFileSync(path, "utf8").match(/\b(?:get|list|set|delete|read|search|market)_[a-z_]+/g) ?? [];
      const known = new Set([...REGISTRY.map((read) => read.name), "market_status"]);
      expect(names.length).toBeGreaterThan(15);
      expect([...new Set(names)].filter((name) => !known.has(name))).toEqual([]);
    }
  );
});

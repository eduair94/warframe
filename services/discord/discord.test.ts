import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { generateKeyPairSync, sign, type KeyObject } from "crypto";
import { linkTokenWorks } from "../../app/app/utils/discord";
import type { StoredPayment } from "../adFreeRules";
import { ApiError } from "../publicApi/params";
import { fromDiscord, discordToken, publicKeyOf, readDiscordToken } from "./api";
import { DiscordBot } from "./bot";
import { commandList, completions, marketMessage } from "./commands";
import { rolesFor, supporterAmount } from "./links";
import { botWords, siteLanguage } from "./words";

const calls: { method: string; url: string; data?: any }[] = [];
let answers: Record<string, { status: number; data: unknown }> = {};
jest.mock("axios", () => ({
  __esModule: true,
  default: {
    request: async ({ method, url, data }: any) => {
      const path = url.replace("https://discord.com/api/v10", "");
      calls.push({ method, url: path, data });
      return answers[`${method} ${path}`] ?? { status: 200, data: {} };
    },
  },
}));

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const hex = (publicKey as KeyObject).export({ format: "der", type: "spki" }).subarray(12).toString("hex");
const signed = (body: unknown, at = Date.now()) => {
  const rawBody = JSON.stringify(body);
  const timestamp = String(Math.floor(at / 1000));
  return {
    rawBody,
    headers: { "x-signature-timestamp": timestamp, "x-signature-ed25519": sign(null, Buffer.from(timestamp + rawBody), privateKey).toString("hex") },
  };
};

const items = [
  { item_name: "Ash Prime Set", url_name: "ash_prime_set", tags: [], sell: 49, buy: 40, volume: 3, change7d: 4 },
  { item_name: "Ash Prime Systems", url_name: "ash_prime_systems", tags: [], sell: 20, buy: 10, volume: 30 },
];
let slow = 0;
const context = {
  reads: {
    get: async (path: string): Promise<any> => {
      if (slow) await new Promise((resolve) => setTimeout(resolve, slow));
      if (path === "/market_analytics") return { items, meta: {} };
      if (path === "/i18n/items/es") return { map: { ash_prime_set: "Conjunto de Ash Prime" } };
      return { relics: [], sets: [], sell: [], buy: [] };
    },
  },
  pages: {} as any,
};

beforeEach(() => {
  process.env.DISCORD_BOT_TOKEN = "test-token";
  calls.length = 0;
  slow = 0;
  answers = { "GET /applications/@me": { status: 200, data: { id: "77", verify_key: hex, interactions_endpoint_url: "" } } };
  jest.useFakeTimers({ doNotFake: ["nextTick", "queueMicrotask", "setImmediate"] });
});
afterEach(() => jest.useRealTimers());

describe("requests of Discord", () => {
  const key = publicKeyOf(hex);

  it("takes what Discord signed and nothing else", () => {
    const { headers, rawBody } = signed({ type: 1 });
    expect(fromDiscord(key, headers, rawBody)).toBe(true);
    expect(fromDiscord(key, headers, `${rawBody} `)).toBe(false);
    expect(fromDiscord(key, { ...headers, "x-signature-ed25519": "00".repeat(64) }, rawBody)).toBe(false);
    expect(fromDiscord(key, { ...headers, "x-signature-timestamp": undefined }, rawBody)).toBe(false);
    expect(fromDiscord(key, {}, rawBody)).toBe(false);
  });

  it("does not take an old request again", () => {
    const { headers, rawBody } = signed({ type: 1 }, Date.now() - 10 * 60_000);
    expect(fromDiscord(key, headers, rawBody)).toBe(false);
  });
});

describe("link token", () => {
  it("says who asked for it, for fifteen minutes", () => {
    const now = Date.now();
    const token = discordToken({ id: "123456789012345678", name: "Ordis ✦" }, now);
    expect(readDiscordToken(token, now)).toEqual({ id: "123456789012345678", name: "Ordis ✦" });
    expect(readDiscordToken(token, now + 16 * 60_000)).toBeNull();
    expect(readDiscordToken(token.replace("123456789012345678", "123456789012345679"), now)).toBeNull();
    expect(readDiscordToken(undefined)).toBeNull();
    expect(linkTokenWorks(token, now)).toBe(true);
    expect(linkTokenWorks(token, now + 16 * 60_000)).toBe(false);
    expect(linkTokenWorks("", now)).toBe(false);
  });

  it("is worth nothing without a bot", () => {
    const token = discordToken({ id: "123456789012345678", name: "Ordis" });
    delete process.env.DISCORD_BOT_TOKEN;
    expect(readDiscordToken(token)).toBeNull();
  });
});

describe("roles", () => {
  const pay = (amount: number, approvedAt: string, status = "approved"): StoredPayment =>
    ({ id: approvedAt, orderId: "o", uid: "u", currency: "USD", months: 12, amount, status, approvedAt: new Date(approvedAt) }) as StoredPayment;
  const ads = new Date("2026-01-01");

  it("follows the highest payment that still has time", () => {
    const now = new Date("2026-06-01");
    expect(supporterAmount([], ads, now)).toBe(0);
    expect(supporterAmount([pay(20, "2026-02-01"), pay(5, "2026-03-01")], ads, now)).toBe(20);
    // The first year is over, the second is the one of the small payment.
    expect(supporterAmount([pay(20, "2026-02-01"), pay(5, "2026-03-01")], ads, new Date("2027-06-01"))).toBe(5);
    expect(supporterAmount([pay(20, "2026-02-01")], ads, new Date("2027-02-02"))).toBe(0);
  });

  it("gives nothing for a payment that was given back or did not arrive", () => {
    expect(supporterAmount([pay(20, "2026-02-01", "refunded"), pay(10, "2026-02-01", "pending")], ads, new Date("2026-06-01"))).toBe(0);
  });

  it("gives one supporter role, next to the one of a connected account", () => {
    const config = { roles: { linked: "L", supporters: { 5: "meso", 10: "neo", 20: "axi" } } } as any;
    expect(rolesFor(0, config)).toEqual(["L"]);
    expect(rolesFor(5, config)).toEqual(["L", "meso"]);
    expect(rolesFor(20, config)).toEqual(["L", "axi"]);
  });
});

describe("commands", () => {
  it("fits in what Discord takes", () => {
    for (const command of commandList()) {
      expect(command.name).toMatch(/^[a-z]{1,32}$/);
      const texts = [command.description, ...Object.values(command.description_localizations)];
      for (const option of (command as any).options ?? []) texts.push(option.description, ...(Object.values(option.description_localizations) as string[]));
      for (const text of texts) expect(text.length).toBeLessThanOrEqual(100);
    }
  });

  it("has every label in the three languages", () => {
    for (const language of ["es", "pt"]) {
      expect(Object.keys(botWords(language)).sort()).toEqual(Object.keys(botWords("en")).sort());
    }
    expect(["es-419", "pt-BR", "zh-TW", "ja", "sv-SE", undefined].map(siteLanguage)).toEqual(["es", "pt", "zh-hant", "ja", "en", "en"]);
  });

  it("completes a name in the language of the person, the set first", async () => {
    expect(await completions("price", "conjunto ash", "es", context)).toEqual([{ name: "Conjunto de Ash Prime", value: "ash_prime_set" }]);
    expect((await completions("price", "ash prime", "en", context)).map((one) => one.value)).toEqual(["ash_prime_set", "ash_prime_systems"]);
    expect(await completions("today", "a", "en", context)).toEqual([]);
  });

  it("links the page in the language of the person", async () => {
    const message = await marketMessage("price", "ash_prime_set", "es", context);
    expect(message.embeds[0]).toMatchObject({ title: "Ash Prime Set", url: "https://tennoledger.com/es/set/ash_prime_set" });
    expect(message.embeds[0].description).toContain("Pocas ventas");
  });
});

describe("the bot", () => {
  const command = (name: string, value?: string, user = "1") => ({
    type: 2,
    token: "secret-token",
    locale: "en-US",
    member: { user: { id: user, username: "ordis" } },
    data: { name, options: value ? [{ value }] : [] },
  });
  const started = async () => {
    const bot = new DiscordBot(context, { accountOf: async () => null, unlink: async () => false } as any);
    await bot.start();
    return bot;
  };
  const send = (bot: DiscordBot, body: unknown): Promise<any> => {
    const { headers, rawBody } = signed(body);
    return bot.receive(headers, rawBody);
  };

  it("sends its commands and its address once it knows its key, and answers the check", async () => {
    const bot = await started();
    expect(calls.map((one) => `${one.method} ${one.url}`)).toEqual([
      "GET /applications/@me",
      "PUT /applications/77/commands",
      "PATCH /applications/@me",
    ]);
    expect(await send(bot, { type: 1 })).toEqual({ type: 1 });
  });

  it("keeps the roles up to date also when Discord refuses its commands", async () => {
    answers["PUT /applications/77/commands"] = { status: 400, data: {} };
    const syncAll = jest.fn(async () => undefined);
    await new DiscordBot(context, { syncAll } as any).start();
    await jest.advanceTimersByTimeAsync(5 * 60_000);
    expect(syncAll).toHaveBeenCalledTimes(1);
    expect(calls.filter((one) => one.method === "PUT").length).toBeGreaterThan(1);
  });

  it("refuses with 401 what is not signed", async () => {
    const bot = await started();
    const { rawBody } = signed({ type: 1 });
    await expect(bot.receive({}, rawBody)).rejects.toMatchObject({ status: 401 });
    await expect(new DiscordBot(context).receive({}, rawBody)).rejects.toBeInstanceOf(ApiError);
  });

  it("answers a price, and never calls anybody", async () => {
    const answer = await send(await started(), command("price", "ash_prime_set"));
    expect(answer.type).toBe(4);
    expect(answer.data.allowed_mentions).toEqual({ parse: [] });
  });

  it("shows a name that does not exist only to who wrote it", async () => {
    const answer = await send(await started(), command("price", "@everyone"));
    expect(answer.data).toMatchObject({ flags: 64, allowed_mentions: { parse: [] } });
  });

  it("gives the link only to who asked, with a token of that person", async () => {
    const answer = await send(await started(), { ...command("link"), member: { user: { id: "123456", username: "ordis" } } });
    expect(answer.data.flags).toBe(64);
    const url = answer.data.components[0].components[0].url;
    expect(url).toMatch(/^https:\/\/tennoledger\.com\/account#discord=/);
    expect(readDiscordToken(url.split("#discord=")[1])).toEqual({ id: "123456", name: "ordis" });
  });

  it("asks for time when the data is slow, and writes the answer later", async () => {
    const bot = await started();
    slow = 5_000;
    const answer = send(bot, command("price", "ash_prime_set"));
    await jest.advanceTimersByTimeAsync(2_000);
    expect(await answer).toEqual({ type: 5, data: {} });
    await jest.advanceTimersByTimeAsync(20_000);
    expect(calls.at(-1)).toMatchObject({ method: "PATCH", url: "/webhooks/77/secret-token/messages/@original" });
  });

  it("stops one person who writes too many commands, and not the others", async () => {
    const bot = await started();
    for (let count = 0; count < 20; count++) await send(bot, command("help"));
    expect((await send(bot, command("help"))).data.content).toBe(botWords("en").slowDown);
    expect((await send(bot, command("help", undefined, "2"))).data.content).toBe(botWords("en").help);
  });
});

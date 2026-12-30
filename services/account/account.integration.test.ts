/**
 * The account features against a real MongoDB, in a database of its own that is dropped at the end:
 *   MONGODB_TEST_URI=mongodb://127.0.0.1:27017 npx jest services/account/account.integration.test.ts
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { randomBytes } from "crypto";
import { blankChat, MAX_CHATS, type AssistantChat } from "../../app/app/utils/assistant/chats";
import { COLLECTIONS } from "../../constants";
import { mongoose } from "../../database";
import { readChannels, removeChannel, setChannel, setWeekly, stopEmail, type ChannelsDoc, channelDocs } from "../alerts/channels";
import { AlertDispatcher } from "../alerts/dispatcher";
import { alertEvents, claimDue, recentEvents, type AlertEvent } from "../alerts/events";
import type { Sent } from "../alerts/senders";
import { collection } from "../collection";
import { returnDaily, takeDaily } from "../dailyCounter";
import type { PriceMap } from "../pushEval";
import { discordToken, DiscordError } from "../discord/api";
import { discordLinks, DiscordRoles } from "../discord/links";
import { SiteFeedback } from "../siteFeedback";
import { UserDataService } from "../UserDataService";
import { AccountStore } from "./AccountStore";
import { SUPPORTER } from "../../app/app/utils/apiLimits";
import { ApiKeys } from "./ApiKeys";
import { clearChats, deleteChat, getChat, getPicture, listChats, putChat, putPicture, removeAllChats } from "./Chats";
import { ensureAccountIndexes } from "./indexes";

const sent: string[] = [];
let answer: Sent = { state: "sent" };
const record = (channel: string, name: string): Promise<Sent> => {
  sent.push(`${channel}:${name}`);
  return Promise.resolve(answer);
};
jest.mock("../alerts/senders", () => ({
  DAILY_LIMIT: "daily_limit",
  sendAlertMail: (_doc: unknown, events: { name: string }[]) => record("email", events.map((one) => one.name).join("+")),
  sendWebhook: (_to: unknown, event: { name: string }) => record("webhook", event.name),
  sendDiscord: (_to: unknown, event: { name: string }) => record("discord", event.name),
  sendTelegram: (_to: unknown, event: { name: string }) => record("telegram", event.name),
}));

jest.mock("../../app/app/utils/discord", () => ({
  DISCORD: { guild: "G", invite: "", roles: { linked: "L", supporters: { 5: "meso", 10: "neo", 20: "axi" } }, channels: {} },
  DISCORD_LINK_HASH: "discord=",
}));
/** What the server of Discord would hold, and how it answers. */
const held = new Map<string, Set<string>>();
let discordFails: { status: number; code: number } | null = null;
let discordFailsFor = "";
let discordHangs: Promise<void> | null = null;
let letGo = (): void => undefined;
let discordCalls = 0;
jest.mock("../discord/api", () => {
  const real = jest.requireActual<typeof import("../discord/api")>("../discord/api");
  return {
    ...real,
    discordCall: async (method: string, path: string) => {
      discordCalls++;
      if (discordFails) throw new real.DiscordError(discordFails.status, discordFails.code, 0, "test");
      await new Promise((resolve) => setTimeout(resolve, 5));
      const [, person, role] = /members\/(\d+)\/roles\/(\w+)$/.exec(path)!;
      if (discordHangs) await discordHangs;
      if (role === discordFailsFor) throw new real.DiscordError(404, 10011, 0, "test");
      const roles = held.get(person) ?? new Set<string>();
      if (method === "PUT") roles.add(role);
      else roles.delete(role);
      held.set(person, roles);
    },
  };
});

const MAX_KEYS = SUPPORTER.keys.account;
const uri = process.env.MONGODB_TEST_URI;
const database = `tenno_test_${randomBytes(4).toString("hex")}`;
const withMongo = uri ? describe : describe.skip;
const user = { uid: "tenno", email: "tenno@example.com", emailVerified: true, name: "Tenno", picture: null, provider: "password" } as any;
const DISCORD = "https://discord.com/api/webhooks/123/abc-DEF";
const alert = (below: number | null, extra = {}) => ({
  url_name: "ash_prime_set",
  item_name: "Ash Prime Set",
  below,
  above: null,
  nearLowest: false,
  ...extra,
});

withMongo("with MongoDB", () => {
  beforeAll(async () => {
    process.env.CLOUDFLARE_EMAIL_SENDING_TOKEN = "test";
    await mongoose.connect(uri!, { dbName: database });
    await ensureAccountIndexes();
  });
  afterAll(async () => {
    if (mongoose.connection.db?.databaseName === database) await mongoose.connection.db.dropDatabase();
    await mongoose.disconnect();
  });
  beforeEach(async () => {
    sent.length = 0;
    answer = { state: "sent" };
    for (const name of [
      COLLECTIONS.USERS,
      COLLECTIONS.API_KEYS,
      COLLECTIONS.ALERT_CHANNELS,
      COLLECTIONS.ALERT_EVENTS,
      COLLECTIONS.CHATS,
      COLLECTIONS.CHAT_IMAGES,
      COLLECTIONS.COUNTERS,
      COLLECTIONS.FEEDBACK,
      COLLECTIONS.DISCORD_LINKS,
      COLLECTIONS.AD_FREE_PAYMENTS,
    ])
      await collection(name).deleteMany({});
  });

  describe("Discord roles", () => {
    const ORDIS = "123456";
    const token = (id = ORDIS) => discordToken({ id, name: "ordis" });
    const rolesOf = (id = ORDIS) => [...(held.get(id) ?? [])].sort();
    const roles = new DiscordRoles("2026-01-01");
    const pay = (uid: string, amount: number, approvedAt: string) =>
      collection<any>(COLLECTIONS.AD_FREE_PAYMENTS).insertOne({
        _id: `${uid}-${approvedAt}`,
        uid,
        amount,
        months: 12,
        status: "approved",
        approvedAt: new Date(approvedAt),
      });
    beforeEach(() => {
      process.env.DISCORD_BOT_TOKEN = "test-token";
      held.clear();
      discordFails = null;
      discordCalls = 0;
    });

    it("gives the role of the payment, and takes it back when the year ends or the money goes back", async () => {
      const now = new Date("2026-06-01");
      await pay("tenno", 10, "2026-02-01");
      expect(await roles.link("tenno", token(), now)).toEqual({ linked: { name: "ordis", inServer: true } });
      expect(rolesOf()).toEqual(["L", "neo"]);
      discordCalls = 0;
      await roles.syncAll(now);
      expect(discordCalls).toBe(0);
      await pay("tenno", 20, "2026-03-01");
      await roles.syncAll(now);
      expect(rolesOf()).toEqual(["L", "axi"]);
      await roles.syncAll(new Date("2028-03-01"));
      expect(rolesOf()).toEqual(["L"]);
      await collection<any>(COLLECTIONS.AD_FREE_PAYMENTS).updateMany({}, { $set: { status: "refunded" } });
      await roles.syncAll(now);
      expect(rolesOf()).toEqual(["L"]);
    });

    it("refuses a token that was changed", async () => {
      await expect(roles.link("tenno", `${token()}x`)).rejects.toMatchObject({ code: "expired_link" });
      expect(await discordLinks().countDocuments({})).toBe(0);
    });

    it("keeps one Discord account per account and one account per Discord account", async () => {
      await pay("tenno", 20, "2026-02-01");
      const now = new Date("2026-06-01");
      await roles.link("tenno", token(), now);
      await roles.link("tenno", token("777777"), now);
      expect(rolesOf()).toEqual([]);
      expect(rolesOf("777777")).toEqual(["L", "axi"]);
      // The same Discord account in an account that did not pay.
      await roles.link("other", token("777777"), now);
      expect(rolesOf("777777")).toEqual(["L"]);
      expect(await roles.read("tenno")).toEqual({ linked: null });
      expect(await roles.accountOf("777777")).toBe("other");
    });

    it("knows who is not in the server, and gives the roles when they join and ask", async () => {
      discordFails = { status: 404, code: 10007 };
      expect(await roles.link("tenno", token())).toEqual({ linked: { name: "ordis", inServer: false } });
      const before = discordCalls;
      await roles.syncAll();
      expect(discordCalls).toBe(before);
      discordFails = null;
      expect(await roles.refresh("tenno")).toMatchObject({ inServer: true });
      expect(rolesOf()).toEqual(["L"]);
    });

    it("lets an account go while Discord is down, and takes the roles back later", async () => {
      await roles.link("tenno", token());
      discordFails = { status: 500, code: 0 };
      expect(await roles.unlink({ uid: "tenno" })).toBe(true);
      expect(await roles.read("tenno")).toEqual({ linked: null });
      expect(await roles.accountOf(ORDIS)).toBeNull();
      expect(rolesOf()).toEqual(["L"]);
      discordFails = null;
      await roles.syncAll();
      expect(rolesOf()).toEqual([]);
      expect(await discordLinks().countDocuments({})).toBe(0);
    });

    it("remembers a role through a failure, so that it can still be taken back", async () => {
      const now = new Date("2026-06-01");
      await pay("tenno", 20, "2026-02-01");
      await roles.link("tenno", token(), now);
      discordFails = { status: 500, code: 0 };
      await expect(roles.refresh("tenno", now)).rejects.toBeInstanceOf(DiscordError);
      discordFails = null;
      await collection<any>(COLLECTIONS.AD_FREE_PAYMENTS).updateMany({}, { $set: { status: "refunded" } });
      await roles.syncAll(now);
      expect(rolesOf()).toEqual(["L"]);
      discordFails = { status: 500, code: 0 };
      await expect(roles.refresh("tenno", now)).rejects.toBeInstanceOf(DiscordError);
      discordFails = null;
      await roles.unlink({ uid: "tenno" });
      expect(rolesOf()).toEqual([]);
    });

    it("gives in the next pass what a failure did not let it give", async () => {
      discordFails = { status: 500, code: 0 };
      await roles.link("tenno", token());
      discordFails = null;
      await roles.syncAll();
      expect(rolesOf()).toEqual(["L"]);
    });

    it("leaves no role behind when everything happens at once", async () => {
      const now = new Date("2026-06-01");
      await pay("tenno", 20, "2026-02-01");
      for (let round = 0; round < 5; round++) {
        await roles.link("tenno", token(), now);
        await Promise.all([
          roles.refresh("tenno", now),
          roles.syncAll(new Date("2028-06-01")),
          roles.unlink({ discordId: ORDIS }),
          roles.refresh("tenno", now),
          roles.syncAll(now),
        ]);
        expect(rolesOf()).toEqual([]);
        expect(await discordLinks().countDocuments({})).toBe(0);
      }
    });

    it("links again while a removal waits, also to another account, and only with what that account paid", async () => {
      const now = new Date("2026-06-01");
      await pay("tenno", 20, "2026-02-01");
      await roles.link("tenno", token(), now);
      discordFails = { status: 500, code: 0 };
      await roles.unlink({ uid: "tenno" });
      expect(await roles.link("other", token(), now)).toEqual({ linked: { name: "ordis", inServer: false } });
      discordFails = null;
      await roles.syncAll(now);
      expect(rolesOf()).toEqual(["L"]);
    });

    it("ends a paid role also when another one cannot be given", async () => {
      await pay("tenno", 20, "2026-02-01");
      await roles.link("tenno", token(), new Date("2026-06-01"));
      discordFailsFor = "L";
      await roles.syncAll(new Date("2028-06-01"));
      discordFailsFor = "";
      expect(rolesOf()).toEqual(["L"]);
    });

    it("does not make a person wait for Discord, nor for the others", async () => {
      await roles.link("tenno", token());
      await roles.link("other", token("777777"));
      discordHangs = new Promise((resolve) => (letGo = resolve));
      const slow = roles.refresh("other");
      const began = Date.now();
      expect(await roles.unlink({ uid: "tenno" })).toBe(true);
      expect(Date.now() - began).toBeLessThan(7_000);
      expect(await roles.read("tenno")).toEqual({ linked: null });
      letGo();
      discordHangs = null;
      await slow;
      await roles.syncAll();
      expect(rolesOf()).toEqual([]);
      expect(rolesOf("777777")).toEqual(["L"]);
    });

    it("forgets a role that no longer exists in the server", async () => {
      await roles.link("tenno", token());
      discordFails = { status: 404, code: 10011 };
      await roles.unlink({ uid: "tenno" });
      expect(await discordLinks().countDocuments({})).toBe(0);
    });

    it("goes on with the others when one fails, but stops when Discord asks to slow down", async () => {
      discordFails = { status: 500, code: 0 };
      for (const uid of ["a", "b"]) await roles.link(uid, token(uid === "a" ? "111111" : "222222"));
      discordCalls = 0;
      await roles.syncAll();
      expect(discordCalls).toBe(2);
      discordFails = { status: 429, code: 0 };
      await expect(roles.syncAll()).rejects.toBeInstanceOf(DiscordError);
    });
  });

  describe("API keys", () => {
    it("shows the key once, stores its hash, and stops trusting a deleted one at once", async () => {
      const keys = new ApiKeys();
      const { key, record: made } = await keys.create("tenno", { name: "  my   sheet ", scopes: ["alerts:write"] }, MAX_KEYS);
      expect(made).toMatchObject({ name: "my sheet", tail: key.slice(-4), scopes: ["read", "alerts:write"] });
      expect(JSON.stringify(await collection(COLLECTIONS.API_KEYS).find({}).toArray())).not.toContain(key);
      expect(await keys.verify(key)).toEqual({ uid: "tenno", scopes: ["read", "alerts:write"] });
      await expect(keys.remove("somebody-else", made.id)).rejects.toMatchObject({ status: 404 });
      expect(await keys.verify(key)).not.toBeNull();
      await keys.remove("tenno", made.id);
      expect(await keys.verify(key)).toBeNull();
    });

    it("has a limit for each account", async () => {
      const keys = new ApiKeys();
      for (let i = 0; i < MAX_KEYS; i++) await keys.create("tenno", { name: `key ${i}` }, MAX_KEYS);
      await expect(keys.create("tenno", { name: "one more" }, MAX_KEYS)).rejects.toMatchObject({ status: 409 });
      expect((await keys.create("another", { name: "mine" }, MAX_KEYS)).record.scopes).toEqual(["read"]);
    });
  });

  describe("alerts of an account", () => {
    it("lets a program and an open page edit the same list without losing either", async () => {
      const users = new UserDataService();
      const store = new AccountStore("tenno");
      await expect(store.setAlert(alert(50))).rejects.toMatchObject({ status: 404 });
      const opened = await users.getOrCreate(user);
      await new Promise((resolve) => setTimeout(resolve, 5));
      await store.setAlert(alert(50));
      const page = {
        braton_prime_set: {
          url_name: "braton_prime_set",
          item_name: "Braton Prime Set",
          addedAt: opened.data.updatedAt,
          updatedAt: opened.data.updatedAt,
          ownedQty: 1,
        },
      };
      const saved = await users.saveSection(user, "watchlist", page, opened.data.updatedAt);
      expect(Object.keys(saved.kept ?? {})).toEqual(["ash_prime_set"]);
      expect(Object.keys(saved.watchlist).sort()).toEqual(["ash_prime_set", "braton_prime_set"]);
      expect(await store.alerts()).toEqual([alert(50)]);
      expect(await store.deleteAlert("ash_prime_set")).toBe(true);
      expect(await store.deleteAlert("ash_prime_set")).toBe(false);
      expect(await store.alerts()).toEqual([]);
    });
  });

  describe("alert channels", () => {
    let prices: PriceMap;
    let payers: string[] = [];
    let dispatcher: AlertDispatcher;
    const at = (minutes: number) => new Date(Date.UTC(2027, 0, 1, 0, minutes));
    beforeEach(async () => {
      prices = { ash_prime_set: { sell: 60 } };
      payers = [];
      dispatcher = new AlertDispatcher(async () => prices, { isActive: async () => false, activeAccounts: async () => payers });
      await new UserDataService().getOrCreate(user);
      await new AccountStore("tenno").setAlert(alert(50));
      await setChannel(user, "discord", { url: DISCORD, locale: "es" });
      await setChannel(user, "email", {});
    });

    it("tells each crossing once, on every channel", async () => {
      await dispatcher.runOnce(at(0));
      expect(sent).toEqual([]);
      prices.ash_prime_set.sell = 45;
      await dispatcher.runOnce(at(1));
      await dispatcher.runOnce(at(2));
      expect(sent.sort()).toEqual(["discord:Ash Prime Set", "email:Ash Prime Set"]);
      const [event] = await recentEvents("tenno");
      expect(event).toMatchObject({ kind: "below", price: 45, target: 50, path: expect.stringContaining("/es/") });
      expect(event.deliveries.map((one) => one.state)).toEqual(["sent", "sent"]);
    });

    it("tries again later when a target fails, and leaves it when it is gone", async () => {
      await removeChannel("tenno", "email");
      prices.ash_prime_set.sell = 45;
      answer = { state: "failed", error: "HTTP 500" };
      const start = new Date();
      const later = (minutes: number) => new Date(start.getTime() + minutes * 60_000);
      await dispatcher.runOnce(start);
      await dispatcher.runOnce(start);
      expect(sent).toHaveLength(1);
      answer = { state: "failed", error: "HTTP 404", final: true, gone: true };
      await dispatcher.runOnce(later(2));
      await dispatcher.runOnce(later(600));
      expect(sent).toHaveLength(2);
      expect((await recentEvents("tenno"))[0].deliveries[0]).toMatchObject({ state: "failed", tries: 2, error: "HTTP 404" });
      expect((await readChannels("tenno")).channels.discord).toMatchObject({ active: false });
      answer = { state: "sent" };
      await dispatcher.test("tenno", "discord");
      expect((await readChannels("tenno")).channels.discord).toMatchObject({ active: true, failingSince: null });
    });

    it("tells only the next crossing after the last channel was removed and one was added", async () => {
      prices.ash_prime_set.sell = 45;
      await dispatcher.runOnce(at(0));
      await removeChannel("tenno", "email");
      await removeChannel("tenno", "discord");
      sent.length = 0;
      await dispatcher.runOnce(at(1));
      await setChannel(user, "discord", { url: DISCORD });
      await dispatcher.runOnce(at(2));
      expect(sent).toEqual([]);
      prices.ash_prime_set.sell = 60;
      await dispatcher.runOnce(at(3));
      prices.ash_prime_set.sell = 45;
      await dispatcher.runOnce(at(4));
      expect(sent).toEqual(["discord:Ash Prime Set"]);
    });

    it("sends one summary a week to a supporter who wants it, and none to the rest", async () => {
      await removeChannel("tenno", "email");
      const hour = (hours: number) => new Date(Date.UTC(2027, 0, 1, hours));
      prices = { ash_prime_set: { sell: 60, volume: 40, change7d: 20 } };
      await collection(COLLECTIONS.USERS).updateOne(
        { uid: "tenno" },
        { $set: { "data.vault.ash_prime_set": { url_name: "ash_prime_set", item_name: "Ash Prime Set", qty: 2 } } }
      );
      await dispatcher.runOnce(hour(0));
      expect(sent).toEqual([]);
      payers = ["tenno"];
      await setWeekly("tenno", false);
      await dispatcher.runOnce(hour(2));
      expect(sent).toEqual([]);
      await setWeekly("tenno", true);
      await dispatcher.runOnce(hour(4));
      await dispatcher.runOnce(hour(6));
      expect(sent).toEqual(["discord:Tu semana en Warframe"]);
      const [event] = await recentEvents("tenno");
      expect(event).toMatchObject({ kind: "weekly", body: expect.stringContaining("120p"), path: "/es/vault" });
      await dispatcher.runOnce(hour(4 + 7 * 24));
      expect(sent).toHaveLength(2);
    });

    it("keeps the summary for later when the mails of the day are used", async () => {
      await removeChannel("tenno", "discord");
      prices = { ash_prime_set: { sell: 60, volume: 40, change7d: 20 } };
      await collection(COLLECTIONS.USERS).updateOne(
        { uid: "tenno" },
        { $set: { "data.vault.ash_prime_set": { url_name: "ash_prime_set", item_name: "Ash Prime Set", qty: 2 } } }
      );
      payers = ["tenno"];
      answer = { state: "skipped", error: "daily_limit" };
      const start = new Date();
      await dispatcher.runOnce(start);
      expect(sent).toHaveLength(1);
      expect((await recentEvents("tenno"))[0].deliveries[0]).toMatchObject({ state: "pending", tries: 0 });
      answer = { state: "sent" };
      await dispatcher.runOnce(new Date(start.getTime() + 7 * 60 * 60_000));
      expect(sent).toHaveLength(2);
      expect((await recentEvents("tenno"))[0].deliveries[0].state).toBe("sent");
    });

    it("puts every alert of a pass in one mail, however many there are", async () => {
      await removeChannel("tenno", "discord");
      const store = new AccountStore("tenno");
      for (let n = 0; n < 120; n++) {
        await store.setAlert({ ...alert(50), url_name: `item_${n}_set`, item_name: `Item ${n}` });
        prices[`item_${n}_set`] = { sell: 45 };
      }
      await dispatcher.runOnce(at(0));
      await dispatcher.runOnce(at(1));
      expect(sent).toHaveLength(1);
      expect(sent[0].split("+")).toHaveLength(120);
      expect(await alertEvents().countDocuments({ "deliveries.state": "sent" })).toBe(120);
    }, 60_000);

    it("sends the alert of one account in the first pass, whatever the queue of others", async () => {
      const queued = (uid: string, n: number, minute: number): AlertEvent => ({
        id: `evt_${uid}_${n}`,
        dedupeKey: `${uid}:${n}`,
        uid,
        at: at(minute),
        kind: "below",
        slug: "ash_prime_set",
        name: `${uid} ${n}`,
        price: 45,
        target: 50,
        title: "",
        body: "",
        path: "/",
        deliveries: [
          { channel: "email", state: "sent", tries: 1, nextAt: null, error: null },
          { channel: "discord", state: "pending", tries: 0, nextAt: at(minute), error: null },
        ],
      });
      const crowd = ["one", "two", "three", "four", "five"];
      await alertEvents().insertMany(crowd.flatMap((uid) => Array.from({ length: 1500 }, (_, n) => queued(uid, n, 0))) as any);
      await alertEvents().insertOne(queued("tenno", 0, 30) as any);
      const claimed = await claimDue(at(40));
      expect(claimed).toHaveLength(200);
      expect(claimed.every((one) => one.delivery.channel === "discord")).toBe(true);
      const count = (uid: string) => claimed.filter((one) => one.event.uid === uid).length;
      expect(crowd.map(count).sort()).toEqual([39, 40, 40, 40, 40]);
      expect(count("tenno")).toBe(1);
      expect(await claimDue(at(40))).toHaveLength(200);
    }, 60_000);

    it("tries a target that fails once in a pass, and the rest of its alerts wait without losing a try", async () => {
      await removeChannel("tenno", "email");
      const store = new AccountStore("tenno");
      for (const slug of ["braton_prime_set", "soma_prime_set"]) {
        await store.setAlert({ ...alert(50), url_name: slug, item_name: slug });
        prices[slug] = { sell: 45 };
      }
      prices.ash_prime_set.sell = 45;
      answer = { state: "failed", error: "timeout" };
      const start = new Date();
      await dispatcher.runOnce(start);
      expect(sent).toHaveLength(1);
      const tries = (await recentEvents("tenno")).map(({ deliveries: [one] }) => [one.state, one.tries]);
      expect(tries.sort()).toEqual([
        ["pending", 0],
        ["pending", 0],
        ["pending", 1],
      ]);
      answer = { state: "sent" };
      await dispatcher.runOnce(new Date(start.getTime() + 5 * 60_000));
      expect(sent).toHaveLength(4);
      expect((await recentEvents("tenno")).map(({ deliveries: [one] }) => one.state)).toEqual(["sent", "sent", "sent"]);
    });

    it("writes one event when a pass is repeated after a crash", async () => {
      prices.ash_prime_set.sell = 45;
      const before = (await channelDocs().findOne({ uid: "tenno" })) as ChannelsDoc;
      await dispatcher.runOnce(at(0));
      await channelDocs().updateOne({ uid: "tenno" }, { $set: { rev: before.rev, state: before.state } });
      await dispatcher.runOnce(at(1));
      expect(await alertEvents().countDocuments({})).toBe(1);
      expect(sent).toHaveLength(2);
    });

    it("never shows the secret part of an address, and the mail link turns only the mail off", async () => {
      const shown = JSON.stringify(await readChannels("tenno"));
      expect(shown).not.toContain("abc-DEF");
      const { email } = (await channelDocs().findOne({ uid: "tenno" })) as ChannelsDoc;
      expect(await stopEmail(email!.stop)).toBe(true);
      expect(await stopEmail(email!.stop)).toBe(false);
      const { channels } = await readChannels("tenno");
      expect([channels.email, !!channels.discord]).toEqual([null, true]);
      await removeChannel("tenno", "discord");
      expect(Object.values((await readChannels("tenno")).channels)).toEqual([null, null, null, null, null]);
    });
  });

  describe("saved conversations", () => {
    const chat = (id: number, updatedAt: number, images: string[] = []): AssistantChat => ({
      ...blankChat(updatedAt, `chat-${String(id).padStart(8, "0")}`),
      title: `Question ${id}`,
      updatedAt,
      turns: [
        {
          id: `turn-${String(id).padStart(8, "0")}`,
          askedAt: updatedAt,
          at: updatedAt,
          question: `Question ${id}`,
          ...(images.length ? { images: images.map((one) => ({ id: one, width: 10, height: 10 })) } : {}),
          answer: { text: "45 platinum", at: updatedAt, model: "test:model" },
        },
      ],
    });
    const PNG = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]).toString("base64")}`;

    it("joins two devices, and a deleted one does not come back", async () => {
      const now = Date.now() - 1000;
      const one = chat(1, now);
      expect(await putChat("tenno", one.id, one)).toEqual({ rev: 1 });
      expect(await getChat("tenno", one.id)).toMatchObject({ rev: 1, chat: { id: one.id } });
      await expect(getChat("another", one.id)).rejects.toMatchObject({ status: 404 });
      await deleteChat("tenno", one.id);
      expect(await putChat("tenno", one.id, one)).toHaveProperty("goneAt");
      expect(await listChats("tenno")).toEqual([]);
    });

    it("keeps the newest ones when the account is full", async () => {
      const now = Date.now() - 100_000;
      for (let i = 0; i <= MAX_CHATS; i++) {
        const one = chat(i, now + i);
        await putChat("tenno", one.id, one);
      }
      const list = await listChats("tenno");
      expect(list).toHaveLength(MAX_CHATS);
      expect(list.map((one) => one.title)).not.toContain("Question 0");
      const old = chat(999, now - 5000);
      expect(await putChat("tenno", old.id, old)).toHaveProperty("goneAt");
    });

    it("takes only pictures that a conversation of the account names, and drops them with it", async () => {
      const picture = "pict-00000001";
      const one = chat(1, Date.now() - 1000, [picture]);
      await expect(putPicture("tenno", picture, PNG)).rejects.toMatchObject({ status: 404 });
      await putChat("tenno", one.id, one);
      await putPicture("tenno", picture, PNG);
      await putPicture("tenno", picture, PNG);
      expect(await getPicture("tenno", picture)).toBe(PNG);
      await expect(getPicture("another", picture)).rejects.toMatchObject({ status: 404 });
      await clearChats("tenno");
      await expect(getPicture("tenno", picture)).rejects.toMatchObject({ status: 404 });
      await removeAllChats("tenno");
      expect(await collection(COLLECTIONS.CHATS).countDocuments({})).toBe(0);
    });
  });

  it("counts a daily limit once for calls at the same time", async () => {
    const taken = await Promise.all(Array.from({ length: 12 }, () => takeDaily("mail", 5)));
    expect(taken.filter(Boolean)).toHaveLength(5);
    expect(await takeDaily("mail", 5, new Date(Date.now() + 24 * 60 * 60_000))).toBe(true);
  });

  it("gives back a use that came to nothing", async () => {
    expect(await takeDaily("message", 1)).toBe(true);
    expect(await takeDaily("message", 1)).toBe(false);
    await returnDaily("message");
    expect(await takeDaily("message", 1)).toBe(true);
  });

  it("refuses nobody while a day has room, also when several calls start it", async () => {
    for (let day = 0; day < 40; day++) {
      const now = new Date(Date.UTC(2027, 0, 1 + day));
      expect(await Promise.all(Array.from({ length: 8 }, () => takeDaily("mail", 65, now)))).toEqual(Array(8).fill(true));
    }
  });

  it("drops the feedback of an account that is deleted, and only that", async () => {
    const feedback = new SiteFeedback();
    const message = { kind: "bug", message: "The set page shows no price", path: "/", locale: "en", fillMs: 9000 };
    await feedback.receive(message, "203.0.113.10", "tenno", "UA");
    await feedback.receive(message, "203.0.113.10", null, "UA");
    await feedback.removeAccount("tenno");
    expect((await collection(COLLECTIONS.FEEDBACK).find({}).toArray()).map((row) => row.uid)).toEqual([null]);
  });

  it("stores feedback without the address of the visitor", async () => {
    const answer = await new SiteFeedback().receive(
      { kind: "bug", message: "The set page shows no price", path: "/set/ash_prime_set?utm=1", locale: "es", fillMs: 9000 },
      "203.0.113.9",
      null,
      "UA"
    );
    expect(answer.ticketId).toMatch(/^BUG-/);
    const rows = await collection(COLLECTIONS.FEEDBACK).find({}).toArray();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ ticketId: answer.ticketId, path: "/set/ash_prime_set", status: "open" });
    expect(JSON.stringify(rows)).not.toContain("203.0.113.9");
  });
});

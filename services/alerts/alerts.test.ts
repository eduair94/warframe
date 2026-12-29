import { describe, expect, it } from "@jest/globals";
import { createHmac, timingSafeEqual } from "crypto";
import { WEBHOOK_CHECK } from "../../app/app/utils/developerSamples";
import { keepApiEdits } from "../account/AccountStore";
import { isPublicAddress, publicHttpsProblem, publicLookup } from "../net/publicHost";
import { findCrossings, type StoredAlert } from "../pushEval";
import { healthAfter, sendingTo, type ChannelsDoc } from "./channels";
import { afterTry, eventFrom, takeTurns } from "./events";
import { feedXml } from "./feed";
import { alertMail, signature, webhookBody } from "./senders";
import { linkToken, readLinkToken } from "./telegram";

const NOW = new Date("2026-12-29T12:00:00.000Z");
const HOUR = 3_600_000;
const alert: StoredAlert = {
  url_name: "ash_prime_set",
  item_name: "Ash <Prime> Set",
  below: 50,
  above: null,
  atl: false,
  notifiedBelow: false,
  notifiedAbove: false,
  notifiedAtl: false,
};
const crossing = findCrossings([alert], { ash_prime_set: { sell: 45 } }).crossings[0];
const event = eventFrom("u1", 3, crossing, ["email", "webhook"], "es", NOW);
const doc = (more: Partial<ChannelsDoc> = {}): ChannelsDoc => ({ uid: "u1", locale: "es", state: [], rev: 0, ...more });
const healthy = { active: true, failureCount: 0, failingSince: null };

describe("events", () => {
  it("tells one crossing once, and again after the price came back", () => {
    const first = findCrossings([alert], { ash_prime_set: { sell: 45 } });
    expect(first.crossings).toHaveLength(1);
    expect(findCrossings(first.alerts, { ash_prime_set: { sell: 44 } }).crossings).toHaveLength(0);
    const back = findCrossings(first.alerts, { ash_prime_set: { sell: 60 } });
    expect(findCrossings(back.alerts, { ash_prime_set: { sell: 45 } }).crossings).toHaveLength(1);
  });

  it("has the same identity when a pass is repeated, and another one on the next change", () => {
    expect(eventFrom("u1", 3, crossing, [], "en", new Date()).dedupeKey).toBe(event.dedupeKey);
    expect(eventFrom("u1", 4, crossing, [], "en", NOW).dedupeKey).not.toBe(event.dedupeKey);
  });

  it("speaks the language of the account", () => {
    expect(event.title).toContain("baja de precio");
    expect(event.path).toBe("/es/set/ash_prime_set");
  });

  it("tries again later and later, and then stops", () => {
    const failed = { state: "failed", error: "HTTP 500" } as const;
    const after = (tries: number) => afterTry({ channel: "webhook", tries }, failed, NOW);
    expect(after(1)).toMatchObject({ state: "pending", nextAt: new Date(NOW.getTime() + 60_000) });
    expect(after(5).nextAt!.getTime() - NOW.getTime()).toBe(6 * HOUR);
    expect(after(6)).toMatchObject({ state: "failed", nextAt: null, error: "HTTP 500" });
    expect(afterTry({ channel: "email", tries: 3 }, failed, NOW).state).toBe("failed");
    expect(afterTry({ channel: "webhook", tries: 1 }, { ...failed, final: true }, NOW).state).toBe("failed");
    expect(afterTry({ channel: "webhook", tries: 1 }, { state: "sent" }, NOW)).toEqual({ state: "sent", nextAt: null, error: null });
  });
});

describe("turns of the queue", () => {
  it("goes around the accounts, so a long queue does not hold a short one", () => {
    expect(takeTurns([["a1", "a2", "a3", "a4"], ["b1"], ["c1", "c2"]], 6)).toEqual(["a1", "b1", "c1", "a2", "c2", "a3"]);
    expect(takeTurns([], 5)).toEqual([]);
  });
});

describe("health of a target", () => {
  it("goes off only after many failures over a day", () => {
    let health: any = healthy;
    for (let n = 0; n < 40; n++) health = healthAfter(health, false, false, new Date(NOW.getTime() + n * 60_000));
    expect(health.active).toBe(true);
    expect(healthAfter(health, false, false, new Date(NOW.getTime() + 24 * HOUR)).active).toBe(false);
    expect(healthAfter({ ...health, active: false }, true, false, NOW)).toEqual(healthy);
  });

  it("goes off at once when the other side deleted it", () => {
    expect(healthAfter(healthy, false, true, NOW).active).toBe(false);
  });

  it("is what decides where the next alert goes", () => {
    expect(
      sendingTo(
        doc({ email: { address: "a@b.co", stop: "x" }, webhook: { url: "", secret: "", ...healthy, active: false }, rss: { secret: "s" } })
      )
    ).toEqual(["email"]);
  });
});

describe("messages", () => {
  it("signs the time and the exact body", () => {
    const body = webhookBody(event, "price_alert");
    const [, unix, hash] = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(signature("whsec_x", body, 1_700_000_000))!;
    expect(hash).toBe(createHmac("sha256", "whsec_x").update(`${unix}.${body}`).digest("hex"));
    expect(JSON.parse(body)).toMatchObject({
      type: "price_alert",
      price: 45,
      alert: { kind: "below", target: 50 },
      item: { slug: "ash_prime_set" },
    });
  });

  it("is what the sample of the developers page checks", () => {
    const code = WEBHOOK_CHECK.replace(/^import .*$/m, "").replace("export function", "return function");
    const isFromUs = new Function("createHmac", "timingSafeEqual", code)(createHmac, timingSafeEqual) as (
      body: string,
      header: string,
      secret: string
    ) => boolean;
    const now = Math.floor(Date.now() / 1000);
    expect(isFromUs("{}", signature("whsec_x", "{}", now), "whsec_x")).toBe(true);
    expect(isFromUs("{ }", signature("whsec_x", "{}", now), "whsec_x")).toBe(false);
    expect(isFromUs("{}", signature("whsec_x", "{}", now - 3600), "whsec_x")).toBe(false);
  });

  it("joins the alerts of a pass in one mail, with a way out and without raw HTML", () => {
    const mail = alertMail(doc({ email: { address: "a@b.co", stop: "tok" } }), [event, { ...event, name: "Blind Rage" }]);
    expect(mail.to).toBe("a@b.co");
    expect(mail.subject).toMatch(/^2 alertas de precio/);
    expect(mail.html).not.toContain("Ash <Prime>");
    expect(mail.headers["List-Unsubscribe"]).toMatch(/^<https:\/\/.+\/alerts\/stop\/tok>$/);
    expect(mail.text).toContain("/alerts/stop/tok");
  });

  it("writes a feed that a reader can parse", () => {
    const xml = feedXml("s".repeat(32), "es", [event]);
    expect(xml).toContain("Ash &#60;Prime&#62; Set");
    expect(xml).toContain(`<guid isPermaLink="false">${event.id}</guid>`);
  });
});

describe("Telegram link", () => {
  const uid = "AbCdEfGhIjKlMnOpQrStUvWxYz12";
  it("fits in the link and carries the account for 15 minutes", () => {
    process.env.TELEGRAM_BOT_TOKEN = "1:test";
    const token = linkToken(uid, NOW.getTime());
    expect(token).toMatch(/^[\w-]{1,64}$/);
    expect(readLinkToken(token, NOW.getTime() + 14 * 60_000)).toBe(uid);
    expect(readLinkToken(token, NOW.getTime() + 16 * 60_000)).toBeNull();
    expect(readLinkToken(token.slice(0, -1) + "3", NOW.getTime())).toBeNull();
    expect(readLinkToken("", NOW.getTime())).toBeNull();
    process.env.TELEGRAM_BOT_TOKEN = "2:other";
    expect(readLinkToken(token, NOW.getTime())).toBeNull();
    delete process.env.TELEGRAM_BOT_TOKEN;
  });
});

describe("addresses that a user types", () => {
  it.each([
    "http://example.com",
    "https://localhost/x",
    "https://localhost./x",
    "https://127.0.0.1",
    "https://10.1.2.3",
    "https://169.254.169.254/latest",
    "https://[::1]/",
    "https://2130706433/",
    "https://db.internal",
    "https://router",
    "https://u:p@example.com",
    "ftp://x.com",
    "nope",
  ])("refuses %s", (url) => {
    expect(publicHttpsProblem(url)).toBeTruthy();
  });

  it("takes a public one", () => {
    expect(publicHttpsProblem("https://hooks.example.com/a?b=1")).toBeNull();
  });

  it("knows internal addresses, also wrapped in IPv6", () => {
    expect(["10.0.0.1", "100.100.1.1", "::1", "::ffff:192.168.1.1", "64:ff9b::a00:1", "fe80::1", "not-an-ip"].some(isPublicAddress)).toBe(
      false
    );
    expect(["1.1.1.1", "2606:4700::1111"].every(isPublicAddress)).toBe(true);
  });

  it("refuses a name that resolves to this machine", async () => {
    const error = await new Promise((resolve) => publicLookup("localhost", { all: true } as any, (e: any) => resolve(e)));
    expect(error).toBeInstanceOf(Error);
  });
});

describe("a browser that saves an old copy of the watchlist", () => {
  const entry = (alertBelow: number | null, updatedAt: string): any => ({ url_name: "x", alertBelow, updatedAt });
  const BASE = "2026-12-29T10:00:00.000Z";
  const LATER = "2026-12-29T11:00:00.000Z";

  it("does not undo an alert that a program made later", () => {
    const { value, kept } = keepApiEdits({}, { x: entry(5, LATER) }, { x: LATER }, BASE);
    expect(value.x.alertBelow).toBe(5);
    expect(Object.keys(kept)).toEqual(["x"]);
    expect(keepApiEdits({ x: entry(9, BASE) }, { x: entry(5, LATER) }, { x: LATER }, BASE).value.x.alertBelow).toBe(5);
  });

  it("can change or remove it once it has seen it", () => {
    expect(keepApiEdits({}, { x: entry(5, BASE) }, { x: BASE }, LATER).value).toEqual({});
    expect(keepApiEdits({ x: entry(9, "2026-12-29T12:00:00.000Z") }, { x: entry(5, LATER) }, { x: LATER }, BASE).value.x.alertBelow).toBe(
      9
    );
  });

  it("replaces everything when it does not say what it saw", () => {
    expect(keepApiEdits({}, { x: entry(5, LATER) }, { x: LATER }, undefined).value).toEqual({});
  });
});

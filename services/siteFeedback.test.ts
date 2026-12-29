import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { cleanPath, kindFromHash, looksAutomated, makeTicketId, readFeedback } from "../app/app/utils/siteFeedback";

const insertOne = jest.fn(async (_doc: any) => ({}));
const sendMail = jest.fn(async (_mail: any) => undefined);
let mailOn = true;
jest.mock("./collection", () => ({
  collection: () => ({ insertOne: (doc: any) => insertOne(doc) }),
  isDuplicateKey: (error: any) => error?.code === 11000,
}));
jest.mock("./dailyCounter", () => ({ takeDaily: async () => true }));
jest.mock("./mailer", () => ({
  ...(jest.requireActual("./mailer") as object),
  mailEnabled: () => mailOn,
  sendMail: (mail: any) => sendMail(mail),
}));
import { SiteFeedback } from "./siteFeedback";

const good = {
  kind: "bug",
  message: "The price <b>is wrong</b> here",
  email: "Me@Example.com",
  path: "/set/ash?q=secret#x",
  locale: "es",
  fillMs: 5000,
  tech: { viewport: "1280x800", screen: "x", language: "es-UY" },
};
const settle = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => {
  mailOn = true;
  insertOne.mockImplementation(async () => ({}));
  sendMail.mockImplementation(async () => undefined);
});

describe("feedback form", () => {
  it("cleans what it keeps", () => {
    expect(readFeedback(good)).toEqual({
      record: {
        kind: "bug",
        message: good.message,
        email: "me@example.com",
        path: "/set/ash",
        locale: "es",
        tech: { viewport: "1280x800", screen: null, language: "es-UY" },
      },
    });
    expect((readFeedback({ ...good, kind: "suggestion" }) as any).record.tech).toBeNull();
    expect(["https://x.com", "//x.com", "x", "/a b", null].map(cleanPath)).toEqual(["/", "/", "/", "/", "/"]);
  });

  it.each([
    [{ kind: "x" }, "kind"],
    [{ message: "short" }, "message_short"],
    [{ message: "x".repeat(4001) }, "message_long"],
    [{ email: "nope" }, "email"],
    [{ message: { $gt: "" } }, "message_short"],
  ])("refuses %j", (change, error) => {
    expect(readFeedback({ ...good, ...change })).toEqual({ error });
  });

  it("opens from the address and knows a program", () => {
    expect([kindFromHash("#bug"), kindFromHash("#suggestion"), kindFromHash("#other")]).toEqual(["bug", "suggestion", null]);
    expect([
      looksAutomated(good),
      looksAutomated({ ...good, website: "x" }),
      looksAutomated({ ...good, fillMs: 10 }),
      looksAutomated({}),
    ]).toEqual([false, true, true, true]);
    expect(makeTicketId("bug", new Uint8Array([0, 31, 32, 10, 255]))).toBe("BUG-0Z0AZ");
  });
});

describe("feedback route", () => {
  it("stores first and mails after, with the sender in Reply-To and no raw HTML", async () => {
    const { ticketId } = await new SiteFeedback().receive(good, "1.1.1.1", "uid1", "Firefox");
    await settle();
    expect(ticketId).toMatch(/^BUG-[0-9A-Z]{5}$/);
    expect(insertOne).toHaveBeenCalledWith(expect.objectContaining({ ticketId, uid: "uid1", userAgent: "Firefox", status: "open" }));
    expect(JSON.stringify(insertOne.mock.calls)).not.toContain("1.1.1.1");
    expect(sendMail).toHaveBeenCalledWith(
      expect.objectContaining({ replyTo: "me@example.com", subject: expect.stringContaining(`[${ticketId}] Tenno Ledger:`) })
    );
    expect((sendMail.mock.calls[0][0] as any).html).not.toContain("<b>");
  });

  it("answers well when the mail fails or is off", async () => {
    sendMail.mockImplementation(async () => {
      throw new Error("smtp");
    });
    await expect(new SiteFeedback().receive(good, "a", null, "")).resolves.toMatchObject({ ok: true });
    mailOn = false;
    await expect(new SiteFeedback().receive(good, "a", null, "")).resolves.toMatchObject({ ok: true });
    await settle();
    expect(insertOne).toHaveBeenCalledTimes(2);
  });

  it("drops a program without telling it, and stops a flood", async () => {
    const box = new SiteFeedback();
    await expect(box.receive({ ...good, website: "spam" }, "b", null, "")).resolves.toMatchObject({ ok: true });
    expect(insertOne).not.toHaveBeenCalled();
    for (let n = 0; n < 4; n++) await box.receive(good, "b", null, "");
    await expect(box.receive(good, "b", null, "")).rejects.toMatchObject({ status: 429 });
  });

  it("fails when it could not store, so the person sends it again", async () => {
    insertOne.mockImplementation(async () => {
      throw new Error("down");
    });
    await expect(new SiteFeedback().receive(good, "c", null, "")).rejects.toThrow("down");
  });
});

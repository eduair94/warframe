import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { AdFreeService } from "./AdFreeService";
import type { AdFreeStorage } from "./AdFreeStore";
import type { AdFreeOrder, ProviderPayment, StoredPayment } from "./adFreeRules";
import { PaypalError, type PaypalGateway } from "./PaypalClient";

class MemoryStore implements AdFreeStorage {
  orders = new Map<string, AdFreeOrder>();
  paid = new Map<string, StoredPayment>();
  async createOrder(order: AdFreeOrder) {
    this.orders.set(order._id, { ...order });
  }
  async setProviderRef(id: string, ref: string) {
    this.orders.get(id)!.providerRef = ref;
  }
  async closeOrder(id: string, at: Date) {
    this.orders.get(id)!.closedAt = at;
  }
  async findOrder(id: string) {
    return this.orders.get(id) ?? null;
  }
  async findOrderByRef(ref: string) {
    return [...this.orders.values()].find((o) => o.providerRef === ref) ?? null;
  }
  async ordersSince(uid: string, since: Date) {
    return [...this.orders.values()].filter((o) => o.uid === uid && o.createdAt >= since);
  }
  async savePayment(payment: ProviderPayment, order: AdFreeOrder) {
    const before = this.paid.get(payment.id);
    this.paid.set(payment.id, {
      ...payment,
      approvedAt: before?.approvedAt ?? payment.approvedAt,
      uid: order.uid,
      months: order.months,
    });
  }
  async findPayment(id: string) {
    return this.paid.get(id) ?? null;
  }
  async payments(uid: string) {
    return [...this.paid.values()].filter((p) => p.uid === uid);
  }
}

/** PayPal as the service sees it: orders that a buyer approves and captures that change state. */
class FakePaypal implements PaypalGateway {
  approved = new Set<string>();
  captures = new Map<string, any>();
  signed = true;
  settles = 0;
  declines = new Set<string>();
  amountOverride: string | null = null;
  async createOrder(order: AdFreeOrder) {
    return { id: `PP-${order._id}`, url: `https://www.paypal.com/checkoutnow?token=PP-${order._id}` };
  }
  async settleOrder(ref: string, orderId: string, mayCapture: boolean) {
    this.settles++;
    if (mayCapture && this.declines.has(ref)) return { captures: [], declined: true };
    if (mayCapture && this.approved.has(ref) && !this.captures.has(`CAP-${ref}`)) {
      this.captures.set(`CAP-${ref}`, {
        id: `CAP-${ref}`,
        status: "COMPLETED",
        custom_id: orderId,
        amount: { currency_code: "USD", value: this.amountOverride ?? "5.00" },
        update_time: "2027-01-10T00:00:00Z",
      });
    }
    const capture = this.captures.get(`CAP-${ref}`);
    return { captures: capture ? [capture] : [], declined: false };
  }
  async getCapture(id: string) {
    return this.captures.get(id);
  }
  async verifyWebhook() {
    return this.signed;
  }
}

const event = (type: string, resource: unknown) => JSON.stringify({ event_type: type, resource });

describe("AdFreeService", () => {
  let store: MemoryStore;
  let paypal: FakePaypal;
  let service: AdFreeService;
  let now: Date;

  beforeEach(() => {
    store = new MemoryStore();
    paypal = new FakePaypal();
    now = new Date("2027-01-10T00:00:00Z");
    service = new AdFreeService(
      store,
      paypal,
      { siteUrl: "https://tennoledger.com", adsSince: "2027-01-01" },
      () => now
    );
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  const buy = async (uid = "ana") => {
    await service.checkout(uid, { amount: 5 }, "en");
    return [...store.orders.values()].at(-1)!;
  };

  it("turns the ads off for twelve months after a captured payment", async () => {
    const order = await buy();
    paypal.approved.add(order.providerRef!);
    const { result, summary } = await service.confirm("ana", order._id);
    expect(result).toBe("approved");
    expect(summary).toMatchObject({ active: true, until: "2028-01-10T00:00:00.000Z" });
  });

  it("gives nothing for coming back without paying", async () => {
    const order = await buy();
    const { result, summary } = await service.confirm("ana", order._id);
    expect(result).toBe("unpaid");
    expect(summary.active).toBe(false);
  });

  it("does not confirm somebody else's order, nor call PayPal for it", async () => {
    const order = await buy("ana");
    paypal.approved.add(order.providerRef!);
    const { result, summary } = await service.confirm("bruno", order._id);
    expect(result).toBe("unknown");
    expect(summary.active).toBe(false);
    expect(paypal.settles).toBe(0);
  });

  it("refuses an order id that is not a string", async () => {
    expect((await service.confirm("ana", { $ne: null })).result).toBe("unknown");
  });

  it("ignores a capture for a different amount than the order", async () => {
    const order = await buy();
    paypal.approved.add(order.providerRef!);
    paypal.amountOverride = "0.01";
    expect((await service.confirm("ana", order._id)).summary.active).toBe(false);
    expect(store.paid.size).toBe(0);
  });

  it("counts one payment once, whatever arrives and how often", async () => {
    const order = await buy();
    paypal.approved.add(order.providerRef!);
    await Promise.all([
      service.confirm("ana", order._id),
      service.webhook({}, event("CHECKOUT.ORDER.APPROVED", { id: order.providerRef })),
    ]);
    const capture = event("PAYMENT.CAPTURE.COMPLETED", { id: `CAP-${order.providerRef}` });
    expect(await service.webhook({}, capture)).toBe(200);
    expect(await service.webhook({}, capture)).toBe(200);
    expect(await service.summary("ana")).toMatchObject({ until: "2028-01-10T00:00:00.000Z" });
  });

  it("takes the period back when PayPal says the payment was refunded", async () => {
    const order = await buy();
    paypal.approved.add(order.providerRef!);
    await service.confirm("ana", order._id);
    const id = `CAP-${order.providerRef}`;
    paypal.captures.set(id, { ...paypal.captures.get(id), status: "REFUNDED" });
    const refund = event("PAYMENT.CAPTURE.REFUNDED", {
      id: "REFUND-1",
      links: [{ rel: "up", href: `https://api.paypal.com/v2/payments/captures/${id}` }],
    });
    expect(await service.webhook({}, refund)).toBe(200);
    expect((await service.summary("ana")).active).toBe(false);
  });

  it("does nothing with an event whose signature PayPal does not confirm", async () => {
    const order = await buy();
    paypal.approved.add(order.providerRef!);
    paypal.signed = false;
    const answer = await service.webhook({}, event("CHECKOUT.ORDER.APPROVED", { id: order.providerRef }));
    expect(answer).toBe(401);
    expect(store.paid.size).toBe(0);
    expect(await service.webhook({}, "not json")).toBe(400);
  });

  it("finds the payment of somebody who closed the tab, without asking PayPal on every page", async () => {
    const order = await buy();
    paypal.approved.add(order.providerRef!);
    expect((await service.summary("ana")).active).toBe(true);
    await service.summary("ana");
    expect(paypal.settles).toBe(1);
  });

  it("does not ask PayPal again about an order it already settled", async () => {
    const order = await buy();
    paypal.approved.add(order.providerRef!);
    await service.confirm("ana", order._id);
    now = new Date(now.getTime() + 10 * 60_000);
    await service.summary("ana");
    expect(paypal.settles).toBe(1);
  });

  it("still answers the period when PayPal is down", async () => {
    await buy();
    paypal.settleOrder = async () => {
      throw new Error("PayPal answered 503");
    };
    expect((await service.summary("ana")).active).toBe(false);
  });

  it("never charges a declined order later, behind the second payment", async () => {
    const first = await buy();
    paypal.approved.add(first.providerRef!);
    paypal.declines.add(first.providerRef!);
    expect((await service.confirm("ana", first._id)).result).toBe("declined");
    // The card works from now on, and PayPal still has the first order as approved.
    paypal.declines.clear();
    const second = await buy();
    paypal.approved.add(second.providerRef!);
    expect((await service.confirm("ana", second._id)).result).toBe("approved");
    now = new Date(now.getTime() + 10 * 60_000);
    await service.summary("ana");
    await service.webhook({}, event("CHECKOUT.ORDER.APPROVED", { id: first.providerRef }));
    await service.confirm("ana", first._id);
    expect(store.paid.size).toBe(1);
    expect(paypal.captures.size).toBe(1);
  });

  it("closes an unpaid order when a new one replaces it", async () => {
    const first = await buy();
    await buy();
    paypal.approved.add(first.providerRef!);
    expect((await service.confirm("ana", first._id)).result).toBe("unpaid");
    expect(paypal.captures.size).toBe(0);
  });

  it("does not sell again while an earlier order is already paid", async () => {
    const first = await buy();
    paypal.approved.add(first.providerRef!);
    expect(await service.checkout("ana", { amount: 5 }, "en")).toEqual({ paid: "approved" });
    expect(store.orders.size).toBe(1);
    expect((await service.summary("ana")).active).toBe(true);
    // Settled: another year is a purchase of its own.
    expect(await service.checkout("ana", { amount: 5 }, "en")).toHaveProperty("url");
  });

  it("does not sell again while a payment is in review", async () => {
    const first = await buy();
    const id = `CAP-${first.providerRef}`;
    const capture = { id, custom_id: first._id, amount: { currency_code: "USD", value: "5.00" } };
    paypal.captures.set(id, { ...capture, status: "PENDING" });
    expect((await service.confirm("ana", first._id)).result).toBe("pending");
    expect(await service.checkout("ana", { amount: 5 }, "en")).toEqual({ paid: "pending" });
    // Still so when the order was closed, and days later.
    await store.closeOrder(first._id, now);
    now = new Date(now.getTime() + 5 * 86_400_000);
    expect(await service.checkout("ana", { amount: 5 }, "en")).toEqual({ paid: "pending" });
    paypal.captures.set(id, { ...capture, status: "DECLINED" });
    expect(await service.checkout("ana", { amount: 5 }, "en")).toHaveProperty("url");
  });

  it("waits for a capture that another request has started", async () => {
    const waits: number[] = [];
    let first: AdFreeOrder;
    service = new AdFreeService(store, paypal, { siteUrl: "", adsSince: "2027-01-01" }, () => now, async (ms) => {
      waits.push(ms);
      // The other request's capture ends meanwhile.
      const id = `CAP-${first.providerRef}`;
      const amount = { currency_code: "USD", value: "5.00" };
      paypal.captures.set(id, { id, status: "COMPLETED", custom_id: first._id, amount });
    });
    first = await buy();
    const settle = paypal.settleOrder.bind(paypal);
    paypal.settleOrder = async (ref, orderId, mayCapture) => {
      if (mayCapture) throw new PaypalError(422, "SOMETHING_NEW");
      return settle(ref, orderId, mayCapture);
    };
    expect(await service.checkout("ana", { amount: 5 }, "en")).toEqual({ paid: "approved" });
    expect(waits).toHaveLength(1);
    expect(store.orders.size).toBe(1);
  });

  it("starts no payment while PayPal cannot say what happened with the last one", async () => {
    await buy();
    paypal.settleOrder = async () => {
      throw new PaypalError(503, "");
    };
    await expect(service.checkout("ana", { amount: 5 }, "en")).rejects.toThrow("503");
    // An order PayPal no longer knows does not block the next sale.
    paypal.settleOrder = async () => {
      throw new PaypalError(404, "RESOURCE_NOT_FOUND");
    };
    expect(await service.checkout("ana", { amount: 5 }, "en")).toHaveProperty("url");
  });

  it("only sells the listed amounts and stops a loop of orders", async () => {
    await expect(service.checkout("ana", { amount: 1 }, "en")).rejects.toThrow("invalid amount");
    await expect(service.checkout("ana", { amount: "5" }, "en")).rejects.toThrow("invalid amount");
    for (let i = 0; i < 20; i++) await service.checkout("ana", { amount: 5 }, "en");
    await expect(service.checkout("ana", { amount: 5 }, "en")).rejects.toThrow("too many orders");
  });

  it("brings the buyer back to the page in their language", async () => {
    const backUrls: string[] = [];
    paypal.createOrder = async (_order: AdFreeOrder, backUrl?: string) => {
      backUrls.push(backUrl!);
      return { id: "PP", url: "https://www.paypal.com/x" };
    };
    await service.checkout("ana", { amount: 5 }, "en");
    await service.checkout("ana", { amount: 5 }, "es");
    expect(backUrls[0]).toMatch(/^https:\/\/tennoledger\.com\/ad-free\?order=tl_/);
    expect(backUrls[1]).toMatch(/^https:\/\/tennoledger\.com\/es\/ad-free\?order=tl_/);
  });

  it("offers nothing without PayPal's credentials", async () => {
    const off = new AdFreeService(store, null, { siteUrl: "", adsSince: undefined });
    await expect(off.checkout("ana", { amount: 5 }, "en")).rejects.toThrow("payments unavailable");
    expect(await off.webhook({}, "{}")).toBe(503);
  });
});

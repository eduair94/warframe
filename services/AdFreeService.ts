/**
 * @fileoverview Paid ad removal: one PayPal payment buys twelve months without ads for the account.
 * No renewal, no card stored here. Every path (return page, webhook, reading the account) asks
 * PayPal for the state of the payment and never believes the browser or the event's body.
 * @module services/AdFreeService
 */
import { randomBytes } from "crypto";
import {
  AD_FREE_CURRENCY,
  AD_FREE_MONTHS,
  adFreePeriod,
  captureIdFromEvent,
  mapCapture,
  matchesOrder,
  parseAmount,
  parseDate,
  type AdFreeOrder,
  type PaymentStatus,
} from "./adFreeRules";
import type { AdFreeStorage } from "./AdFreeStore";
import { PaypalError, type PaypalGateway } from "./PaypalClient";

const DAY_MS = 86_400_000;
/** An approved order PayPal still lets us capture. */
const OPEN_ORDER_MS = 3 * DAY_MS;
const RECONCILE_GAP_MS = 2 * 60_000;
const MAX_ORDERS_PER_DAY = 20;
/** What a capture that another request started may still need to finish. */
const CAPTURE_WAIT_MS = 4000;

export interface AdFreeSummary {
  active: boolean;
  until: string | null;
  waitingMonths: number;
  payments: { amount: number; currency: string; status: PaymentStatus; approvedAt: string | null }[];
}

export type OrderResult = "approved" | "pending" | "declined" | "unpaid" | "unknown";

export class AdFreeService {
  /** Last reconciliation per account, so opening pages does not call PayPal each time. */
  private readonly reconciledAt = new Map<string, number>();

  constructor(
    private readonly store: AdFreeStorage,
    private readonly paypal: PaypalGateway | null,
    private readonly options: { siteUrl: string; adsSince: string | undefined },
    private readonly now: () => Date = () => new Date(),
    private readonly wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))
  ) {}

  private get adsSince(): Date | null {
    return parseDate(this.options.adsSince);
  }

  /**
   * Settles or closes the account's open orders before a new one, so that one purchase can never
   * be charged through two orders. Answers what it found when one of them is already paid, or
   * its payment is still in review at PayPal.
   */
  private async closeOpenOrders(orders: AdFreeOrder[], uid: string): Promise<"approved" | "pending" | null> {
    const payments = await this.store.payments(uid);
    let found: "approved" | "pending" | null = null;
    const note = (result: OrderResult) => {
      if (result === "approved" || (result === "pending" && !found)) found = result;
    };
    // A review can last longer than an order stays open, and outlives its closing.
    for (const payment of payments.filter((p) => p.status === "pending")) {
      const order = await this.store.findOrder(payment.orderId);
      if (order) note(await this.settleOrClose(order));
    }
    const recorded = new Set(payments.map((p) => p.orderId));
    for (const order of orders) {
      if (!order.closedAt && !recorded.has(order._id)) note(await this.settleOrClose(order));
    }
    return found;
  }

  private async settleOrClose(order: AdFreeOrder): Promise<OrderResult> {
    let result: OrderResult = "unpaid";
    let unclear = false;
    try {
      result = await this.reconcile(order);
    } catch (error) {
      // An outage stops the sale. An order PayPal forgot or refuses must not, for good.
      if (!(error instanceof PaypalError) || (error.status !== 404 && error.status !== 422)) throw error;
      unclear = error.status === 422;
    }
    if (result === "approved" || result === "pending") return result;
    const closed = { ...order, closedAt: this.now() };
    await this.store.closeOrder(order._id, closed.closedAt);
    if (!unclear) return result;
    // The refusal may mean that another request is capturing it right now: look once more.
    await this.wait(CAPTURE_WAIT_MS);
    return this.reconcile(closed);
  }

  /** `url` is where the buyer pays; `paid` is the state of an earlier payment that is enough. */
  async checkout(
    uid: string,
    body: any,
    locale: string
  ): Promise<{ url: string } | { paid: "approved" | "pending" }> {
    if (!this.paypal) throw new Error("payments unavailable");
    const amount = parseAmount(body?.amount);
    if (amount === null) throw new Error("invalid amount");
    const now = this.now();
    const recent = await this.store.ordersSince(uid, new Date(now.getTime() - OPEN_ORDER_MS));
    const today = recent.filter((o) => o.createdAt.getTime() >= now.getTime() - DAY_MS);
    if (today.length >= MAX_ORDERS_PER_DAY) throw new Error("too many orders");
    const paid = await this.closeOpenOrders(recent, uid);
    if (paid) return { paid };

    const order: AdFreeOrder = {
      _id: `tl_${randomBytes(12).toString("hex")}`,
      uid,
      amount,
      currency: AD_FREE_CURRENCY,
      months: AD_FREE_MONTHS,
      providerRef: null,
      createdAt: now,
    };
    // Written before PayPal knows about it, so no payment can arrive without its order.
    await this.store.createOrder(order);
    const prefix = locale === "en" ? "" : `/${locale}`;
    const created = await this.paypal.createOrder(order, `${this.options.siteUrl}${prefix}/ad-free?order=${order._id}`);
    await this.store.setProviderRef(order._id, created.id);
    return { url: created.url };
  }

  private async apply(raw: any, fallbackOrderId?: string): Promise<PaymentStatus | null> {
    const payment = mapCapture(raw, fallbackOrderId);
    const order = payment && (await this.store.findOrder(payment.orderId));
    if (!payment || !order || !matchesOrder(order, payment)) {
      console.warn("[ad-free] capture does not match an order", { capture: raw?.id, order: payment?.orderId });
      return null;
    }
    await this.store.savePayment(payment, order);
    return payment.status;
  }

  private async reconcile(order: AdFreeOrder): Promise<OrderResult> {
    if (!this.paypal || !order.providerRef) return "unpaid";
    const { captures, declined } = await this.paypal.settleOrder(order.providerRef, order._id, !order.closedAt);
    const statuses: (PaymentStatus | null)[] = [];
    for (const capture of captures) statuses.push(await this.apply(capture, order._id));
    if (statuses.includes("approved")) return "approved";
    if (statuses.includes("pending")) return "pending";
    if (!declined && !statuses.includes("rejected")) return "unpaid";
    // The page now offers to pay again: this order must not be charged behind that second payment.
    if (!order.closedAt) await this.store.closeOrder(order._id, this.now());
    return "declined";
  }

  /** The buyer came back from PayPal. Only their own order, and only PayPal's word counts. */
  async confirm(uid: string, orderId: unknown): Promise<{ result: OrderResult; amount: number | null; summary: AdFreeSummary }> {
    const order = typeof orderId === "string" && orderId ? await this.store.findOrder(orderId) : null;
    const own = order?.uid === uid ? order : null;
    const result = own ? await this.reconcile(own) : "unknown";
    return { result, amount: own?.amount ?? null, summary: await this.read(uid) };
  }

  /** The account's period. Also picks up a payment whose buyer closed the tab too early. */
  async summary(uid: string): Promise<AdFreeSummary> {
    const now = this.now().getTime();
    if (this.paypal && now - (this.reconciledAt.get(uid) ?? 0) > RECONCILE_GAP_MS) {
      if (this.reconciledAt.size > 5000) this.reconciledAt.clear();
      this.reconciledAt.set(uid, now);
      try {
        const orders = await this.store.ordersSince(uid, new Date(now - OPEN_ORDER_MS));
        if (orders.length) {
          const settled = (await this.store.payments(uid)).filter((p) => p.status !== "pending" && p.status !== "rejected");
          const done = new Set(settled.map((p) => p.orderId));
          await Promise.allSettled(orders.filter((o) => !o.closedAt && !done.has(o._id)).slice(0, 3).map((o) => this.reconcile(o)));
        }
      } catch (error: any) {
        console.warn("[ad-free] reconcile failed", error?.message);
      }
    }
    return this.read(uid);
  }

  private async read(uid: string): Promise<AdFreeSummary> {
    const payments = await this.store.payments(uid);
    const period = adFreePeriod(payments, this.adsSince, this.now());
    return {
      active: period.active,
      until: period.until?.toISOString() ?? null,
      waitingMonths: period.waitingMonths,
      payments: payments.map((p) => ({
        amount: p.amount,
        currency: p.currency,
        status: p.status,
        approvedAt: p.approvedAt ? new Date(p.approvedAt).toISOString() : null,
      })),
    };
  }

  /** Answers the HTTP status for PayPal: anything but 2xx makes it send the event again. */
  async webhook(headers: Record<string, unknown>, rawEvent: string): Promise<number> {
    if (!this.paypal) return 503;
    let event: any;
    try {
      event = JSON.parse(rawEvent);
    } catch {
      return 400;
    }
    if (!(await this.paypal.verifyWebhook(headers, rawEvent))) return 401;
    if (event?.event_type === "CHECKOUT.ORDER.APPROVED") {
      const order = await this.store.findOrderByRef(String(event.resource?.id ?? ""));
      if (order) await this.reconcile(order);
      return 200;
    }
    const captureId = captureIdFromEvent(event);
    if (captureId) {
      const known = await this.store.findPayment(captureId);
      await this.apply(await this.paypal.getCapture(captureId), known?.orderId);
    }
    return 200;
  }
}

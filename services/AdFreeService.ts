/**
 * @fileoverview Paid ad removal and its extras: one payment by PayPal or in crypto buys twelve months
 * for the account. No renewal, no card stored here. Every path (return page, webhook, reading the
 * account) asks the provider for the state of the payment and never believes the browser or the
 * event's body.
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
  parseProvider,
  type AdFreeOrder,
  type PaymentStatus,
  type ProviderPayment,
} from "./adFreeRules";
import type { AdFreeStorage } from "./AdFreeStore";
import type { CryptoGateway } from "./NowpaymentsClient";
import { PaypalError, type PaypalGateway } from "./PaypalClient";

const DAY_MS = 86_400_000;
/** An approved order PayPal still lets us capture. */
const OPEN_ORDER_MS = 3 * DAY_MS;
const RECONCILE_GAP_MS = 2 * 60_000;
const MAX_ORDERS_PER_DAY = 20;
/** What a capture that another request started may still need to finish. */
const CAPTURE_WAIT_MS = 4000;
/** How long an answer about an account is trusted by the parts that ask on every call. */
const ACTIVE_TRUST_MS = 60_000;
/** Payments of one invoice that the return page may add. The signed notices have no such limit. */
const MAX_PAYMENT_REFS = 10;

export interface AdFreeSummary {
  active: boolean;
  until: string | null;
  waitingMonths: number;
  payments: { amount: number; currency: string; status: PaymentStatus; approvedAt: string | null }[];
}

export type OrderResult = "approved" | "pending" | "partial" | "declined" | "unpaid" | "unknown";

export interface PayGateways {
  paypal: PaypalGateway | null;
  crypto: CryptoGateway | null;
}

export class AdFreeService {
  /** Last reconciliation per account, so opening pages does not call the providers each time. */
  private readonly reconciledAt = new Map<string, number>();
  private readonly running = new Map<string, Promise<unknown>>();
  private readonly known = new Map<string, { active: boolean; until: number }>();

  constructor(
    private readonly store: AdFreeStorage,
    private readonly gateways: PayGateways,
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
  async checkout(uid: string, body: any, locale: string): Promise<{ url: string } | { paid: "approved" | "pending" }> {
    const provider = parseProvider(body?.provider);
    const gateway = provider && this.gateways[provider];
    if (!provider || !gateway) throw new Error("payments unavailable");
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
      provider,
      providerRef: null,
      createdAt: now,
    };
    // Written before the provider knows about it, so no payment can arrive without its order.
    await this.store.createOrder(order);
    const prefix = locale === "en" ? "" : `/${locale}`;
    const created = await gateway.createOrder(order, `${this.options.siteUrl}${prefix}/ad-free?order=${order._id}`);
    await this.store.setProviderRef(order._id, created.id);
    return { url: created.url };
  }

  private async apply(payment: ProviderPayment | null): Promise<PaymentStatus | null> {
    const order = payment && (await this.store.findOrder(payment.orderId));
    if (!payment || !order || !matchesOrder(order, payment)) {
      console.warn("[ad-free] payment does not match an order", { payment: payment?.id, order: payment?.orderId });
      return null;
    }
    await this.store.savePayment(payment, order);
    this.known.delete(order.uid);
    return payment.status;
  }

  /** What the provider of the order says about its payments. PayPal's are captured on the way. */
  private async settle(order: AdFreeOrder): Promise<{ payments: (ProviderPayment | null)[]; declined: boolean }> {
    const { paypal, crypto } = this.gateways;
    if (order.provider === "crypto") {
      const payment = crypto && (await crypto.settleOrder(order));
      return { payments: payment ? [payment] : [], declined: false };
    }
    if (!paypal || !order.providerRef) return { payments: [], declined: false };
    const { captures, declined } = await paypal.settleOrder(order.providerRef, order._id, !order.closedAt);
    return { payments: captures.map((capture) => mapCapture(capture, order._id)), declined };
  }

  /** One at a time for each order, over what is stored by then: an older answer must not be saved over a newer one. */
  private async reconcile({ _id }: AdFreeOrder): Promise<OrderResult> {
    const run = (this.running.get(_id) ?? Promise.resolve())
      .catch(() => undefined)
      .then(async () => {
        const order = await this.store.findOrder(_id);
        return order ? this.reconcileNow(order) : "unknown";
      });
    this.running.set(_id, run);
    try {
      return await run;
    } finally {
      if (this.running.get(_id) === run) this.running.delete(_id);
    }
  }

  private async reconcileNow(order: AdFreeOrder): Promise<OrderResult> {
    const { payments, declined } = await this.settle(order);
    const statuses: (PaymentStatus | null)[] = [];
    for (const payment of payments) statuses.push(await this.apply(payment));
    if (statuses.includes("approved")) return "approved";
    if (statuses.includes("pending")) return "pending";
    if (statuses.includes("partial")) return "partial";
    if (!declined && !statuses.includes("rejected")) return "unpaid";
    // The page now offers to pay again: this order must not be charged behind that second payment.
    if (!order.closedAt) await this.store.closeOrder(order._id, this.now());
    return "declined";
  }

  /**
   * The buyer came back. Only their own order, and only the provider's word counts. `paymentId` is what
   * NOWPayments adds to the address: it says which payment to ask about, before the first notice.
   */
  async confirm(
    uid: string,
    orderId: unknown,
    paymentId?: unknown
  ): Promise<{ result: OrderResult; amount: number | null; summary: AdFreeSummary }> {
    const order = typeof orderId === "string" && orderId ? await this.store.findOrder(orderId) : null;
    let own = order?.uid === uid ? order : null;
    if (own?.provider === "crypto" && typeof paymentId === "string" && /^\d{1,20}$/.test(paymentId)) {
      if ((own.paymentRefs?.length ?? 0) < MAX_PAYMENT_REFS) own = await this.remember(own, paymentId);
    }
    const result = own ? await this.reconcile(own) : "unknown";
    return { result, amount: own?.amount ?? null, summary: await this.read(uid) };
  }

  /** The account's period. Also picks up a payment whose buyer closed the tab too early. */
  async summary(uid: string): Promise<AdFreeSummary> {
    const now = this.now().getTime();
    if ((this.gateways.paypal || this.gateways.crypto) && now - (this.reconciledAt.get(uid) ?? 0) > RECONCILE_GAP_MS) {
      if (this.reconciledAt.size > 5000) this.reconciledAt.clear();
      this.reconciledAt.set(uid, now);
      try {
        const orders = await this.store.ordersSince(uid, new Date(now - OPEN_ORDER_MS));
        if (orders.length) {
          const settled = (await this.store.payments(uid)).filter((p) => !["pending", "partial", "rejected"].includes(p.status));
          const done = new Set(settled.map((p) => p.orderId));
          await Promise.allSettled(
            orders
              .filter((o) => !o.closedAt && !done.has(o._id))
              .slice(0, 3)
              .map((o) => this.reconcile(o))
          );
        }
      } catch (error: any) {
        console.warn("[ad-free] reconcile failed", error?.message);
      }
    }
    return this.read(uid);
  }

  private async remember(order: AdFreeOrder, paymentId: string): Promise<AdFreeOrder> {
    if (order.paymentRefs?.includes(paymentId)) return order;
    await this.store.addPaymentRef(order._id, paymentId);
    return { ...order, paymentRefs: [...(order.paymentRefs ?? []), paymentId] };
  }

  /** Whether the account has a paid period now. For limits: from the database, never from a provider. */
  async isActive(uid: string): Promise<boolean> {
    const now = this.now().getTime();
    const hit = this.known.get(uid);
    if (hit && hit.until > now) return hit.active;
    const { active } = await this.read(uid);
    if (this.known.size > 5000) this.known.clear();
    this.known.set(uid, { active, until: now + ACTIVE_TRUST_MS });
    return active;
  }

  /** The accounts with a paid period now. */
  async activeAccounts(): Promise<string[]> {
    const active: string[] = [];
    for (const uid of await this.store.payers()) if (await this.isActive(uid)) active.push(uid);
    return active;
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
    const { paypal } = this.gateways;
    if (!paypal) return 503;
    let event: any;
    try {
      event = JSON.parse(rawEvent);
    } catch {
      return 400;
    }
    if (!(await paypal.verifyWebhook(headers, rawEvent))) return 401;
    if (event?.event_type === "CHECKOUT.ORDER.APPROVED") {
      const order = await this.store.findOrderByRef(String(event.resource?.id ?? ""));
      if (order) await this.reconcile(order);
      return 200;
    }
    const captureId = captureIdFromEvent(event);
    if (captureId) {
      const known = await this.store.findPayment(captureId);
      await this.apply(mapCapture(await paypal.getCapture(captureId), known?.orderId));
    }
    return 200;
  }

  /** The same for NOWPayments. Its notice only says which payment of which order to look at. */
  async cryptoWebhook(headers: Record<string, unknown>, rawEvent: string): Promise<number> {
    const { crypto } = this.gateways;
    if (!crypto) return 503;
    if (!crypto.verifyWebhook(headers, rawEvent)) return 401;
    const event = JSON.parse(rawEvent);
    const order = await this.store.findOrder(String(event?.order_id ?? ""));
    // The account at NOWPayments may serve other sites: their orders are not ours to answer for.
    if (order?.provider !== "crypto" || !event.payment_id) return 200;
    await this.reconcile(await this.remember(order, String(event.payment_id)));
    return 200;
  }
}

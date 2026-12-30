/**
 * @fileoverview Rules of the paid ad removal: amounts, how the answers of PayPal and NOWPayments are
 * read, and how long the payments of one account last. Pure, so everything about money is tested without a network.
 * @module services/adFreeRules
 */

/** What a person can pay, in USD. Every amount buys the same time; more is extra support. */
export const AD_FREE_AMOUNTS = [5, 10, 20] as const;
export const AD_FREE_CURRENCY = "USD";
export const AD_FREE_MONTHS = 12;

export const PAY_PROVIDERS = ["paypal", "crypto"] as const;
export type PayProvider = (typeof PAY_PROVIDERS)[number];

export type PaymentStatus =
  | "approved"
  /** Coins arrived, but fewer than the price. */
  | "partial"
  | "pending"
  | "rejected"
  | "refunded"
  | "reversed";

export interface AdFreeOrder {
  _id: string;
  uid: string;
  amount: number;
  currency: string;
  months: number;
  provider: PayProvider;
  /** PayPal's order id or NOWPayments' invoice id, once it exists. */
  providerRef: string | null;
  /** NOWPayments: the payments made for the invoice, one for each coin or transfer the buyer tried. */
  paymentRefs?: string[];
  createdAt: Date;
  /** Declined, or replaced by a newer order: never captured from then on. */
  closedAt?: Date | null;
}

/** A payment as we understand it. */
export interface ProviderPayment {
  /** PayPal's capture id. For crypto, one id for all the transfers of an order. */
  id: string;
  orderId: string;
  amount: number;
  currency: string;
  status: PaymentStatus;
  approvedAt: Date | null;
}

export interface StoredPayment extends ProviderPayment {
  uid: string;
  months: number;
}

const CAPTURE_STATUS: Record<string, PaymentStatus> = {
  COMPLETED: "approved",
  // Part of it was given back on request; the rest still pays for the period.
  PARTIALLY_REFUNDED: "approved",
  PENDING: "pending",
  DECLINED: "rejected",
  FAILED: "rejected",
  REFUNDED: "refunded",
  REVERSED: "reversed",
};

export function parseAmount(value: unknown): number | null {
  return typeof value === "number" && (AD_FREE_AMOUNTS as readonly number[]).includes(value) ? value : null;
}

export function parseProvider(value: unknown): PayProvider | null {
  return (PAY_PROVIDERS as readonly unknown[]).includes(value) ? (value as PayProvider) : null;
}

export function parseDate(value: unknown): Date | null {
  if (typeof value !== "string" || !value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Reads a PayPal capture. Null when it lacks anything needed to trust it. */
export function mapCapture(raw: any, fallbackOrderId?: string): ProviderPayment | null {
  if (!raw || typeof raw.id !== "string" || !raw.id) return null;
  const orderId = typeof raw.custom_id === "string" && raw.custom_id ? raw.custom_id : fallbackOrderId;
  const status = CAPTURE_STATUS[String(raw.status)];
  const currency = raw.amount?.currency_code;
  const amount = Number(raw.amount?.value);
  if (!orderId || !status || typeof currency !== "string" || !Number.isFinite(amount)) return null;
  return {
    id: raw.id,
    orderId,
    amount,
    currency,
    status,
    // A capture can stay pending for days: the period starts when it completed.
    approvedAt: status === "approved" ? (parseDate(raw.update_time) ?? parseDate(raw.create_time)) : null,
  };
}

/** Exchanges take small fees out of what they send: this share of the price is enough. */
const ENOUGH = 0.95;
const COINS_ON_THE_WAY = ["confirming", "confirmed", "sending"];

/** What one transfer is worth in the currency of the order, at the rate of its invoice. */
function coinsWorth(raw: any, all: any[], order: AdFreeOrder): number {
  if (raw.payment_status !== "finished" && raw.payment_status !== "partially_paid") return 0;
  // A second transfer to the same address is a payment of its own that points to the first one,
  // and only the first one carries the quote.
  const parent = raw.parent_payment_id;
  const quote = parent ? all.find((one) => String(one.payment_id) === String(parent)) : raw;
  if (!quote || quote.pay_currency !== raw.pay_currency) return 0;
  if (!(Math.abs(Number(quote.price_amount) - order.amount) < 0.005)) return 0;
  const share = Number(raw.actually_paid) / Number(quote.pay_amount);
  return Number.isFinite(share) && share > 0 ? share * order.amount : 0;
}

/**
 * All that arrived for one order, as one payment: a buyer can send too little and then the rest.
 * Null while nothing did.
 */
export function cryptoPayment(order: AdFreeOrder, raws: any[]): ProviderPayment | null {
  const mine = raws.filter((raw) => raw?.order_id === order._id && String(raw.price_currency).toUpperCase() === order.currency);
  const counted = mine.filter((raw) => coinsWorth(raw, mine, order) > 0);
  const received = counted.reduce((sum, raw) => sum + coinsWorth(raw, mine, order), 0);
  const any = (...states: string[]) => mine.some((raw) => states.includes(raw.payment_status));
  // Coins that arrived under the minimum fail and stay at NOWPayments: that buyer must not pay again.
  const stuck = mine.some((raw) => raw.payment_status === "failed" && Number(raw.actually_paid) > 0);
  const status: PaymentStatus | null =
    received >= order.amount * ENOUGH
      ? "approved"
      : any(...COINS_ON_THE_WAY)
        ? "pending"
        : any("refunded")
          ? "refunded"
          : received > 0 || stuck
            ? "partial"
            : any("failed")
              ? "rejected"
              : null;
  if (!status) return null;
  const dates = counted.map((raw) => parseDate(raw.updated_at)?.getTime() ?? 0);
  const last = Math.max(0, ...dates);
  return {
    id: `np_${order._id}`,
    orderId: order._id,
    amount: order.amount,
    currency: order.currency,
    status,
    approvedAt: status === "approved" && last ? new Date(last) : null,
  };
}

/** The payment is for this order and for exactly what the order asked. */
export function matchesOrder(order: AdFreeOrder, payment: ProviderPayment): boolean {
  return payment.orderId === order._id && payment.currency === order.currency && Math.abs(payment.amount - order.amount) < 0.005;
}

/** Calendar months in UTC; the 31st of a month without one becomes its last day. */
export function addMonths(from: Date, months: number): Date {
  const date = new Date(from.getTime());
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date;
}

export interface AdFreePeriod {
  active: boolean;
  /** Null while the site has no ads yet: the time has not started to run. */
  until: Date | null;
  /** Paid months that wait for the first ad. */
  waitingMonths: number;
}

/**
 * The period the approved payments add up to, always recomputed from all of them: a repeated
 * webhook changes nothing and a refund takes back exactly its own months.
 *
 * Time only runs while there is something to remove, so a payment made before the site shows
 * ads counts from the day it does.
 */
export function adFreePeriod(payments: StoredPayment[], adsSince: Date | null, now: Date): AdFreePeriod {
  const paid = payments
    .filter((p) => p.status === "approved" && p.approvedAt)
    .sort((a, b) => a.approvedAt!.getTime() - b.approvedAt!.getTime());
  if (!paid.length) return { active: false, until: null, waitingMonths: 0 };
  if (!adsSince || adsSince > now) {
    return { active: true, until: null, waitingMonths: paid.reduce((sum, p) => sum + p.months, 0) };
  }
  let until = adsSince;
  for (const payment of paid) {
    const start = Math.max(until.getTime(), payment.approvedAt!.getTime());
    until = addMonths(new Date(start), payment.months);
  }
  return { active: until > now, until, waitingMonths: 0 };
}

/** The capture a `PAYMENT.CAPTURE.*` event is about. A refund points up to its capture. */
export function captureIdFromEvent(event: any): string | null {
  if (typeof event?.event_type !== "string" || !event.event_type.startsWith("PAYMENT.CAPTURE.")) return null;
  const resource = event.resource ?? {};
  const up = Array.isArray(resource.links)
    ? resource.links.find((link: any) => link?.rel === "up" && /\/captures\//.test(String(link.href)))
    : null;
  if (up) return String(up.href).split("/captures/")[1]?.split(/[/?#]/)[0] || null;
  return typeof resource.id === "string" && resource.id ? resource.id : null;
}

const VERIFY_HEADERS = {
  auth_algo: "paypal-auth-algo",
  cert_url: "paypal-cert-url",
  transmission_id: "paypal-transmission-id",
  transmission_sig: "paypal-transmission-sig",
  transmission_time: "paypal-transmission-time",
} as const;

/**
 * Body of PayPal's verify-webhook-signature call, with the event spliced in exactly as received:
 * PayPal signs the bytes, and an event parsed and written again fails. Null without a full signature.
 */
export function verifyBody(headers: Record<string, unknown>, webhookId: string, rawEvent: string): string | null {
  const fields: Record<string, string> = {};
  for (const [field, header] of Object.entries(VERIFY_HEADERS)) {
    const value = headers[header];
    if (typeof value !== "string" || !value) return null;
    fields[field] = value;
  }
  if (!webhookId) return null;
  const head = JSON.stringify({ ...fields, webhook_id: webhookId });
  return `${head.slice(0, -1)},"webhook_event":${rawEvent}}`;
}

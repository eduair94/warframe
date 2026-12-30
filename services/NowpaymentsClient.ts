/**
 * @fileoverview NOWPayments over REST: the server opens an invoice, the buyer picks a coin and pays on
 * nowpayments.io, and the server asks what arrived. Nothing is captured: coins that arrive are paid.
 * @module services/NowpaymentsClient
 */
import { createHmac, timingSafeEqual } from "crypto";
import { AD_FREE_MONTHS, cryptoPayment, type AdFreeOrder, type ProviderPayment } from "./adFreeRules";

export interface NowpaymentsConfig {
  apiKey: string;
  ipnSecret: string;
  sandbox: boolean;
  /** Where NOWPayments sends its notices. */
  noticeUrl: string;
}

/** Null unless both values exist: without the notices a payment that takes an hour would go unnoticed. */
export function nowpaymentsConfigFromEnv(noticeUrl: string, env: NodeJS.ProcessEnv = process.env): NowpaymentsConfig | null {
  const apiKey = env.NOWPAYMENTS_API_KEY?.trim();
  const ipnSecret = env.NOWPAYMENTS_IPN_SECRET?.trim();
  if (!apiKey || !ipnSecret) return null;
  return { apiKey, ipnSecret, sandbox: env.NOWPAYMENTS_ENV === "sandbox", noticeUrl };
}

export interface CryptoGateway {
  createOrder(order: AdFreeOrder, backUrl: string): Promise<{ id: string; url: string }>;
  /** What the payments known for this order add up to. Null when nothing arrived. */
  settleOrder(order: AdFreeOrder): Promise<ProviderPayment | null>;
  verifyWebhook(headers: Record<string, unknown>, rawEvent: string): boolean;
}

const sorted = (value: any): any => {
  if (Array.isArray(value)) return value.map(sorted);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, sorted(value[key])])
  );
};

/** NOWPayments signs its JSON with the keys in alphabetical order. */
export function noticeSignature(secret: string, rawEvent: string): string {
  return createHmac("sha512", secret)
    .update(JSON.stringify(sorted(JSON.parse(rawEvent))))
    .digest("hex");
}

export class NowpaymentsClient implements CryptoGateway {
  constructor(private readonly config: NowpaymentsConfig) {}

  private async call(path: string, body?: object): Promise<{ status: number; data: any }> {
    const host = this.config.sandbox ? "https://api-sandbox.nowpayments.io" : "https://api.nowpayments.io";
    const res = await fetch(`${host}/v1${path}`, {
      method: body ? "POST" : "GET",
      headers: { "x-api-key": this.config.apiKey, "Content-Type": "application/json" },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    return { status: res.status, data: await res.json().catch(() => null) };
  }

  async createOrder(order: AdFreeOrder, backUrl: string): Promise<{ id: string; url: string }> {
    const { status, data } = await this.call("/invoice", {
      price_amount: order.amount,
      price_currency: order.currency.toLowerCase(),
      order_id: order._id,
      order_description: `Tenno Ledger supporter, ${AD_FREE_MONTHS} months`,
      ipn_callback_url: this.config.noticeUrl,
      success_url: backUrl,
      cancel_url: `${backUrl}&cancelled=1`,
      // A fixed rate raises the minimum: with it no coin takes USD 5 (measured on 2026-12-29).
      is_fixed_rate: false,
      is_fee_paid_by_user: false,
    });
    const url = data?.invoice_url;
    if (status >= 300 || !data?.id || typeof url !== "string" || !url.startsWith("https://"))
      throw new Error(`NOWPayments answered ${status} to a new invoice`);
    return { id: String(data.id), url };
  }

  async settleOrder(order: AdFreeOrder): Promise<ProviderPayment | null> {
    const found = await Promise.all((order.paymentRefs ?? []).map((id) => this.getPayment(id)));
    return cryptoPayment(order, found.filter(Boolean));
  }

  private async getPayment(id: string): Promise<any | null> {
    const { status, data } = await this.call(`/payment/${encodeURIComponent(id)}`);
    // An id that is not theirs says nothing about the money. Any other error means "could not check".
    if (status === 404 || status === 400) return null;
    if (status >= 300 || !data?.payment_id) throw new Error(`NOWPayments answered ${status}`);
    return data;
  }

  verifyWebhook(headers: Record<string, unknown>, rawEvent: string): boolean {
    const sent = headers["x-nowpayments-sig"];
    if (typeof sent !== "string") return false;
    try {
      const expected = Buffer.from(noticeSignature(this.config.ipnSecret, rawEvent));
      const given = Buffer.from(sent.toLowerCase());
      return expected.length === given.length && timingSafeEqual(expected, given);
    } catch {
      return false;
    }
  }
}

/**
 * @fileoverview PayPal Orders v2 over REST for the paid ad removal: the server creates the order,
 * the buyer approves it on paypal.com, the server captures it.
 * @module services/PaypalClient
 */
import { AD_FREE_MONTHS, verifyBody, type AdFreeOrder } from "./adFreeRules";

export interface PaypalConfig {
  clientId: string;
  clientSecret: string;
  webhookId: string;
  sandbox: boolean;
}

/** Null unless all three values exist: without the webhook a refund would go unnoticed. */
export function paypalConfigFromEnv(env: NodeJS.ProcessEnv = process.env): PaypalConfig | null {
  const clientId = env.PAYPAL_CLIENT_ID?.trim();
  const clientSecret = env.PAYPAL_CLIENT_SECRET?.trim();
  const webhookId = env.PAYPAL_WEBHOOK_ID?.trim();
  if (!clientId || !clientSecret || !webhookId) return null;
  return { clientId, clientSecret, webhookId, sandbox: env.PAYPAL_ENV === "sandbox" };
}

/** Refusals of the buyer's card or account. Any other 422 says nothing about the money. */
const DECLINED_ISSUES = new Set([
  "INSTRUMENT_DECLINED",
  "PAYER_ACCOUNT_LOCKED_OR_CLOSED",
  "PAYER_ACCOUNT_RESTRICTED",
  "PAYER_CANNOT_PAY",
  "TRANSACTION_REFUSED",
]);

export class PaypalError extends Error {
  constructor(readonly status: number, readonly issue: string) {
    super(`PayPal answered ${status}${issue ? ` ${issue}` : ""}`);
  }
}

export interface PaypalGateway {
  createOrder(order: AdFreeOrder, backUrl: string): Promise<{ id: string; url: string }>;
  settleOrder(paypalOrderId: string, orderId: string, mayCapture: boolean): Promise<{ captures: any[]; declined: boolean }>;
  getCapture(captureId: string): Promise<any>;
  verifyWebhook(headers: Record<string, unknown>, rawEvent: string): Promise<boolean>;
}

const capturesOf = (order: any): any[] => {
  const captures = order?.purchase_units?.[0]?.payments?.captures;
  return Array.isArray(captures) ? captures : [];
};

export class PaypalClient implements PaypalGateway {
  private token: { value: string; expiresAt: number } | null = null;

  constructor(private readonly config: PaypalConfig) {}

  private get base(): string {
    return this.config.sandbox ? "https://api-m.sandbox.paypal.com" : "https://api-m.paypal.com";
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now()) return this.token.value;
    const basic = Buffer.from(`${this.config.clientId}:${this.config.clientSecret}`).toString("base64");
    const res = await fetch(`${this.base}/v1/oauth2/token`, {
      method: "POST",
      headers: { Authorization: `Basic ${basic}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: "grant_type=client_credentials",
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new PaypalError(res.status, "token");
    const data: any = await res.json();
    // A minute of margin: a token that expires mid-request is a failed capture.
    this.token = { value: data.access_token, expiresAt: Date.now() + (Number(data.expires_in) - 60) * 1000 };
    return this.token.value;
  }

  private async call(path: string, options: { body?: string; requestId?: string } = {}): Promise<any> {
    const res = await fetch(`${this.base}${path}`, {
      method: options.body === undefined ? "GET" : "POST",
      headers: {
        Authorization: `Bearer ${await this.accessToken()}`,
        "Content-Type": "application/json",
        // PayPal's idempotency key: a repeated create or capture returns the first result.
        ...(options.requestId ? { "PayPal-Request-Id": options.requestId } : {}),
      },
      body: options.body,
      signal: AbortSignal.timeout(20_000),
    });
    const data: any = await res.json().catch(() => null);
    if (!res.ok) throw new PaypalError(res.status, String(data?.details?.[0]?.issue ?? data?.name ?? ""));
    return data;
  }

  async createOrder(order: AdFreeOrder, backUrl: string): Promise<{ id: string; url: string }> {
    const data = await this.call("/v2/checkout/orders", {
      requestId: `tl-order-${order._id}`,
      body: JSON.stringify({
        intent: "CAPTURE",
        purchase_units: [
          {
            reference_id: order._id,
            custom_id: order._id,
            description: `Tenno Ledger without ads, ${AD_FREE_MONTHS} months`,
            soft_descriptor: "TENNOLEDGER",
            amount: { currency_code: order.currency, value: order.amount.toFixed(2) },
          },
        ],
        payment_source: {
          paypal: {
            experience_context: {
              brand_name: "Tenno Ledger",
              shipping_preference: "NO_SHIPPING",
              user_action: "PAY_NOW",
              return_url: backUrl,
              cancel_url: `${backUrl}&cancelled=1`,
            },
          },
        },
      }),
    });
    const url = data?.links?.find((l: any) => l?.rel === "payer-action" || l?.rel === "approve")?.href;
    if (!data?.id || !url) throw new Error("PayPal did not return an approval link");
    return { id: data.id, url };
  }

  /** The captures of an order, capturing it first when the buyer approved it and `mayCapture`. */
  async settleOrder(
    paypalOrderId: string,
    orderId: string,
    mayCapture: boolean
  ): Promise<{ captures: any[]; declined: boolean }> {
    const path = `/v2/checkout/orders/${encodeURIComponent(paypalOrderId)}`;
    let order = await this.call(path);
    if (order.status === "APPROVED" && mayCapture) {
      try {
        order = await this.call(`${path}/capture`, { requestId: `tl-capture-${orderId}`, body: "{}" });
      } catch (error) {
        if (!(error instanceof PaypalError) || error.status !== 422) throw error;
        // The webhook and the return page race: what the other one captured counts, not this refusal.
        order = await this.call(path);
        if (!capturesOf(order).length) {
          if (DECLINED_ISSUES.has(error.issue)) return { captures: [], declined: true };
          // Unknown reason: "could not check" is honest, "declined, pay again" may charge twice.
          throw error;
        }
      }
    }
    return { captures: capturesOf(order), declined: false };
  }

  getCapture(captureId: string): Promise<any> {
    return this.call(`/v2/payments/captures/${encodeURIComponent(captureId)}`);
  }

  async verifyWebhook(headers: Record<string, unknown>, rawEvent: string): Promise<boolean> {
    const body = verifyBody(headers, this.config.webhookId, rawEvent);
    if (!body) return false;
    const data = await this.call("/v1/notifications/verify-webhook-signature", { body });
    return data?.verification_status === "SUCCESS";
  }
}

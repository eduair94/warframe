import { describe, expect, it } from "@jest/globals";
import {
  addMonths,
  adFreePeriod,
  captureIdFromEvent,
  mapCapture,
  verifyBody,
  type StoredPayment,
} from "./adFreeRules";

const day = (iso: string) => new Date(`${iso}T00:00:00Z`);
const paid = (approvedAt: string, extra: Partial<StoredPayment> = {}): StoredPayment => ({
  id: approvedAt,
  orderId: "o",
  uid: "ana",
  months: 12,
  amount: 5,
  currency: "USD",
  status: "approved",
  approvedAt: day(approvedAt),
  ...extra,
});

describe("adFreePeriod", () => {
  it("adds a second payment after the first one, not on top of it", () => {
    const period = adFreePeriod([paid("2027-03-01"), paid("2027-02-01")], day("2027-01-01"), day("2027-04-01"));
    expect(period.until).toEqual(day("2029-02-01"));
  });

  it("starts again from the new payment after a gap", () => {
    const period = adFreePeriod([paid("2027-02-01"), paid("2029-05-01")], day("2027-01-01"), day("2029-06-01"));
    expect(period).toMatchObject({ active: true, until: day("2030-05-01") });
  });

  it("does not spend paid time while the site has no ads", () => {
    const payments = [paid("2027-01-10")];
    expect(adFreePeriod(payments, null, day("2027-06-01"))).toEqual({ active: true, until: null, waitingMonths: 12 });
    expect(adFreePeriod(payments, day("2027-06-01"), day("2027-06-02")).until).toEqual(day("2028-06-01"));
  });

  it("ends, and ignores what was refunded, reversed or never completed", () => {
    expect(adFreePeriod([paid("2027-01-10")], day("2027-01-01"), day("2028-01-10")).active).toBe(false);
    for (const status of ["refunded", "reversed", "pending", "rejected"] as const) {
      expect(adFreePeriod([paid("2027-01-10", { status })], null, day("2027-02-01")).active).toBe(false);
    }
  });
});

describe("addMonths", () => {
  it("keeps the day, or takes the last one of a shorter month", () => {
    expect(addMonths(day("2027-01-31"), 1)).toEqual(day("2027-02-28"));
    expect(addMonths(day("2028-02-29"), 12)).toEqual(day("2029-02-28"));
    expect(addMonths(day("2027-12-15"), 12)).toEqual(day("2028-12-15"));
  });
});

describe("mapCapture", () => {
  const raw = { id: "C1", status: "COMPLETED", custom_id: "o", amount: { currency_code: "USD", value: "5.00" } };

  it("reads what is needed and nothing less", () => {
    expect(mapCapture(raw)).toMatchObject({ id: "C1", orderId: "o", amount: 5, status: "approved" });
    expect(mapCapture({ ...raw, custom_id: undefined })).toBeNull();
    expect(mapCapture({ ...raw, custom_id: undefined }, "known")).toMatchObject({ orderId: "known" });
    expect(mapCapture({ ...raw, status: "SOMETHING_NEW" })).toBeNull();
    expect(mapCapture({ ...raw, amount: { currency_code: "USD", value: "x" } })).toBeNull();
    expect(mapCapture(null)).toBeNull();
  });
});

describe("captureIdFromEvent", () => {
  it("follows a refund up to its capture", () => {
    const links = [
      { rel: "self", href: "https://api.paypal.com/v2/payments/refunds/R1" },
      { rel: "up", href: "https://api.paypal.com/v2/payments/captures/C1" },
    ];
    expect(captureIdFromEvent({ event_type: "PAYMENT.CAPTURE.REFUNDED", resource: { id: "R1", links } })).toBe("C1");
  });

  it("does not take the order above a capture for a capture", () => {
    const links = [{ rel: "up", href: "https://api.paypal.com/v2/checkout/orders/O1" }];
    expect(captureIdFromEvent({ event_type: "PAYMENT.CAPTURE.COMPLETED", resource: { id: "C1", links } })).toBe("C1");
    expect(captureIdFromEvent({ event_type: "CUSTOMER.DISPUTE.CREATED", resource: { id: "D1" } })).toBeNull();
  });
});

describe("verifyBody", () => {
  const headers = {
    "paypal-auth-algo": "SHA256withRSA",
    "paypal-cert-url": "https://api.paypal.com/cert",
    "paypal-transmission-id": "t",
    "paypal-transmission-sig": "s",
    "paypal-transmission-time": "2027-01-01T00:00:00Z",
  };

  it("keeps the event's bytes as they came", () => {
    const event = '{"id": "E1",  "amount":5.00}';
    const body = verifyBody(headers, "W1", event)!;
    expect(body.endsWith(`"webhook_event":${event}}`)).toBe(true);
    expect(JSON.parse(body)).toMatchObject({ webhook_id: "W1", transmission_sig: "s", webhook_event: { id: "E1" } });
  });

  it("refuses an incomplete signature", () => {
    expect(verifyBody({ ...headers, "paypal-transmission-sig": undefined }, "W1", "{}")).toBeNull();
    expect(verifyBody(headers, "", "{}")).toBeNull();
  });
});

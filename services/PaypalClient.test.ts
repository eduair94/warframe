import { afterEach, describe, expect, it, jest } from "@jest/globals";
import { PaypalClient } from "./PaypalClient";

const CAPTURE = { id: "CAP-1", status: "COMPLETED" };
const order = (status: string, captures: unknown[] = []) => ({
  id: "PP-1",
  status,
  purchase_units: [{ payments: { captures } }],
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** Answers PayPal's API: the order as each GET finds it, and one refusal or result for the capture. */
function paypal(reads: unknown[], capture: { status: number; body: unknown }) {
  const calls: string[] = [];
  jest.spyOn(globalThis, "fetch").mockImplementation(async (url: any, init: any) => {
    const path = new URL(String(url)).pathname;
    if (path.endsWith("/token")) return json({ access_token: "t", expires_in: 3600 });
    calls.push(`${init.method} ${path}`);
    if (path.endsWith("/capture")) return json(capture.body, capture.status);
    return json(reads.length > 1 ? reads.shift() : reads[0]);
  });
  const client = new PaypalClient({ clientId: "a", clientSecret: "b", webhookId: "c", sandbox: true });
  return { client, calls };
}

const refusal = (issue: string) => ({ status: 422, body: { name: "UNPROCESSABLE_ENTITY", details: [{ issue }] } });

describe("PaypalClient.settleOrder", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("captures an approved order", async () => {
    const { client } = paypal([order("APPROVED")], { status: 201, body: order("COMPLETED", [CAPTURE]) });
    expect(await client.settleOrder("PP-1", "tl_1", true)).toEqual({ captures: [CAPTURE], declined: false });
  });

  it("does not capture a closed order", async () => {
    const { client, calls } = paypal([order("APPROVED")], { status: 201, body: order("COMPLETED", [CAPTURE]) });
    expect(await client.settleOrder("PP-1", "tl_1", false)).toEqual({ captures: [], declined: false });
    expect(calls).toEqual(["GET /v2/checkout/orders/PP-1"]);
  });

  it("believes the order, not the refusal, when another call captured it meanwhile", async () => {
    for (const issue of ["ORDER_ALREADY_CAPTURED", "INSTRUMENT_DECLINED", "SOMETHING_NEW"]) {
      const { client } = paypal([order("APPROVED"), order("COMPLETED", [CAPTURE])], refusal(issue));
      expect(await client.settleOrder("PP-1", "tl_1", true)).toEqual({ captures: [CAPTURE], declined: false });
      jest.restoreAllMocks();
    }
  });

  it("says declined only for a refusal of the card or account", async () => {
    const declined = paypal([order("APPROVED")], refusal("INSTRUMENT_DECLINED"));
    expect(await declined.client.settleOrder("PP-1", "tl_1", true)).toEqual({ captures: [], declined: true });
    jest.restoreAllMocks();
    const unclear = paypal([order("APPROVED")], refusal("SOMETHING_NEW"));
    await expect(unclear.client.settleOrder("PP-1", "tl_1", true)).rejects.toThrow("422 SOMETHING_NEW");
  });
});

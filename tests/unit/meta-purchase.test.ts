import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { buildPurchaseEvent, metaPhone, metaPurchaseConfig, postToMeta, readSignals } from "@/lib/meta-purchase";

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const ORDER = { id: "abcdef12-3456-4789-8abc-def012345678", userId: "u1", amount: 1398, customer: { name: "Asha  R Patil", email: " Asha@Example.com ", phone: "+91 98765 43210" }, pincode: "411001", items: [{ id: "krishna", price: 699, quantity: 2 }] };
const SIGNALS = { fbp: "fb.1.1558571054389.1098115397", fbc: "fb.1.1554763741205.AbC_d-1", ip: "203.0.113.9", userAgent: "Test browser" };

describe("when paid orders are sent to Meta", () => {
  it("stays off without a token", () => expect(metaPurchaseConfig({ RAZORPAY_KEY_ID: "rzp_live_x" })).toBeNull());
  it("never counts a Razorpay test payment as a sale, unless a test code is set", () => {
    expect(metaPurchaseConfig({ META_CAPI_TOKEN: "t", RAZORPAY_KEY_ID: "rzp_test_x" })).toBeNull();
    expect(metaPurchaseConfig({ META_CAPI_TOKEN: "t", RAZORPAY_KEY_ID: "rzp_test_x", META_CAPI_TEST_CODE: "TEST1" })).toMatchObject({ testCode: "TEST1" });
  });
  it("is on for live payments", () => expect(metaPurchaseConfig({ META_CAPI_TOKEN: " t ", RAZORPAY_KEY_ID: "rzp_live_x", NEXT_PUBLIC_SITE_URL: "https://kalacar.in/" })).toEqual({ token: "t", testCode: "", site: "https://kalacar.in" }));
});

describe("the Purchase event", () => {
  const event = buildPurchaseEvent(ORDER, SIGNALS, "https://kalacar.in", 1_766_400_000_500);
  it("has the same name and ID as the Pixel's, so Meta counts the sale once", () => {
    expect(event.event_name).toBe("Purchase");
    expect(event.event_id).toBe(`purchase-${ORDER.id}`);
  });
  it("carries the amount really paid, in rupees, and the murtis", () => {
    expect(event.custom_data).toMatchObject({ currency: "INR", value: 1398, content_ids: ["krishna"], num_items: 2, order_id: ORDER.id });
    expect(event.event_time).toBe(1_766_400_000);
    expect(event.event_source_url).toBe("https://kalacar.in/order-confirmed");
  });
  it("sends personal details only in scrambled form", () => {
    expect(event.user_data).toMatchObject({ em: [sha("asha@example.com")], ph: [sha("919876543210")], fn: [sha("asha")], ln: [sha("patil")], zp: [sha("411001")], country: [sha("in")], fbp: SIGNALS.fbp, fbc: SIGNALS.fbc, client_user_agent: "Test browser" });
    const sent = JSON.stringify(event).toLowerCase();
    for (const plain of ["asha", "patil", "98765", "411001"]) expect(sent).not.toContain(plain);
  });
  it("leaves out what isn't known", () => {
    const sent = JSON.parse(JSON.stringify(buildPurchaseEvent({ ...ORDER, userId: null, customer: { name: "Asha", email: "a@b.in", phone: "12" }, pincode: "" }, null, "https://kalacar.in"))) as { user_data: object };
    expect(Object.keys(sent.user_data).sort()).toEqual(["country", "em", "fn"]);
  });
  it("adds India's code to phone numbers", () => {
    expect(metaPhone("98765 43210")).toBe("919876543210");
    expect(metaPhone("098765 43210")).toBe("919876543210");
    expect(metaPhone("+91 98765-43210")).toBe("919876543210");
  });
});

describe("reading the Pixel's cookies", () => {
  it("takes only well-formed ones", () => {
    const request = new Request("https://kalacar.in/", { headers: { cookie: `a=1; _fbp=${SIGNALS.fbp}; _fbc=<script>`, "user-agent": "UA", "x-forwarded-for": "10.0.0.1, 203.0.113.9" } });
    expect(readSignals(request)).toEqual({ fbp: SIGNALS.fbp, fbc: "", ip: "203.0.113.9", userAgent: "UA" });
  });
});

describe("sending", () => {
  it("keeps the token out of the address and adds the test code only when set", async () => {
    const send = vi.fn(async () => new Response("{}"));
    expect(await postToMeta("123", "secret", "", { a: 1 }, send as unknown as typeof fetch)).toBe("sent");
    const [url, init] = send.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://graph.facebook.com/v25.0/123/events");
    expect(JSON.parse(init.body as string)).toEqual({ data: [{ a: 1 }], access_token: "secret" });
  });
  it("tries again when Meta is down, not when it refuses, and never logs the token", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const answer = (status: number) => (async () => new Response(JSON.stringify({ error: { message: "Bad secret", code: 190 } }), { status })) as unknown as typeof fetch;
    expect(await postToMeta("1", "secret", "", {}, answer(500))).toBe("retry");
    expect(await postToMeta("1", "secret", "", {}, answer(400))).toBe("refused");
    expect(await postToMeta("1", "secret", "", {}, (async () => { throw new Error("offline"); }) as unknown as typeof fetch)).toBe("retry");
    expect(log.mock.calls.flat().join(" ")).not.toContain("secret");
  });
});

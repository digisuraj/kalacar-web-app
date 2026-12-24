import { describe, expect, it } from "vitest";
import { DEFAULT_PAIR_OFFER, lineSaving, lineTotal, pairSaving, parsePairOffer, readPairOffer } from "@/lib/pair-offer";
import { buildOrderEmail } from "@/lib/email-templates";

const offer = { ...DEFAULT_PAIR_OFFER, show: true, price: 1299 };

describe("Buy 2 price", () => {
  it("charges every pair the offer price and a piece left over the usual price", () => {
    expect([1, 2, 3, 4, 5, 10].map(quantity => lineTotal(699, quantity, offer))).toEqual([699, 1299, 1998, 2598, 3297, 6495]);
    expect([1, 2, 3, 4].map(quantity => lineSaving(699, quantity, offer))).toEqual([0, 99, 99, 198]);
  });
  it("changes nothing when it is off, missing, or not cheaper", () => {
    for (const other of [undefined, null, { ...offer, show: false }, { ...offer, price: 1398 }, { ...offer, price: 2000 }, { ...offer, price: 0 }]) expect(lineTotal(699, 2, other)).toBe(1398);
    expect(pairSaving(600, offer)).toBe(0);
  });
});

describe("saved Buy 2 offer", () => {
  it("is off for products saved before it existed", () => {
    for (const value of [null, undefined, "", "not json", [], 5]) expect(readPairOffer(value)).toEqual(DEFAULT_PAIR_OFFER);
  });
  it("keeps the owner's words, including ones cleared on purpose, and refuses unknown icons", () => {
    expect(readPairOffer(JSON.stringify({ ...offer, title: "Get 2", note: "", tag: "", line: "One for home", icon: "heart" }))).toEqual({ show: true, price: 1299, title: "Get 2", note: "", tag: "", line: "One for home", icon: "heart" });
    expect(readPairOffer({ ...offer, icon: "<svg>", title: " " })).toMatchObject({ icon: "gift", title: "Buy 2" });
  });
  it("asks for a price below two bought separately, using the cheapest visible colour", () => {
    expect(parsePairOffer(JSON.stringify(offer), [699])).toEqual({ value: offer });
    expect(parsePairOffer(JSON.stringify({ ...offer, price: 1398 }), [699, 799])).toEqual({ error: expect.stringContaining("less than ₹1398") });
    expect(parsePairOffer(JSON.stringify({ ...offer, price: 0 }), [699])).toHaveProperty("error");
    expect(parsePairOffer(JSON.stringify({ ...offer, price: 12.5 }), [699])).toHaveProperty("error");
    expect(parsePairOffer(JSON.stringify({ ...offer, show: false, price: 0 }), [699])).toMatchObject({ value: { show: false } });
    expect(parsePairOffer("{", [699])).toHaveProperty("error");
  });
});

it("shows the saving in the order email, so the lines add up to the amount paid", () => {
  const email = buildOrderEmail({ orderId: "00000000-0000-4000-8000-000000000000", name: "Asha", email: "asha@example.test", phone: "9876543210", address: "Pune", pincode: "411001", total: 1299, placedAt: new Date("2026-12-24T10:00:00Z"), items: [{ name: "Krishna", variant: "", price: 699, quantity: 2 }], giftWrapPrice: null, couponCode: "", discount: 0, pairSaving: 99, viewLink: null });
  expect(email.text).toContain("Buy 2 offer: −₹99");
  expect(email.text).toContain("Total paid: ₹1,299");
});

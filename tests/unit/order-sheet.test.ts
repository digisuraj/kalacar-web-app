import { describe, expect, it } from "vitest";
import { indiaToday, isDay, parseManualOrder, parseSheetEdit, parseSheetSettings, readSheetSettings } from "@/lib/order-sheet-rules";

const TODAY = "2026-12-01";
const order = (change: Record<string, unknown> = {}) => ({ name: "Asha", phone: "+91 98765 43210", address: "12 MG Road, Pune", pincode: "411001", paymentMethod: "upi", items: [{ variantId: "ganesh-gold", quantity: 2, price: 899 }], ...change });

describe("WhatsApp orders", () => {
  it("keeps the owner's prices and the last 10 digits of the mobile", () => {
    const parsed = parseManualOrder(order(), TODAY);
    expect(parsed).toEqual({ value: { name: "Asha", phone: "9876543210", email: "", address: "12 MG Road, Pune", pincode: "411001", date: TODAY, paymentMethod: "upi", notes: "", takeFromStock: true, deliveryCost: null, items: [{ variantId: "ganesh-gold", quantity: 2, price: 899 }] } });
  });
  it("allows a free murti, a past date, no PIN code and no stock change", () => {
    const parsed = parseManualOrder(order({ pincode: "", date: "2026-11-20", takeFromStock: false, deliveryCost: 90, items: [{ variantId: "x", quantity: 1, price: 0 }] }), TODAY);
    expect(parsed).toMatchObject({ value: { pincode: "", date: "2026-11-20", takeFromStock: false, deliveryCost: 90 } });
  });
  it("refuses missing or wrong details with a plain message", () => {
    expect(parseManualOrder(order({ phone: "12345" }), TODAY)).toEqual({ error: "Enter a 10-digit mobile number." });
    expect(parseManualOrder(order({ date: "2026-12-02" }), TODAY)).toEqual({ error: "Choose an order date that isn't in the future." });
    expect(parseManualOrder(order({ paymentMethod: "bitcoin" }), TODAY)).toEqual({ error: "Choose how the customer paid." });
    expect(parseManualOrder(order({ items: [] }), TODAY)).toEqual({ error: "Add at least one murti." });
    expect(parseManualOrder(order({ items: [{ variantId: "x", quantity: 0, price: 10 }] }), TODAY)).toEqual({ error: "Quantity is a whole number from 1 to 99." });
    expect(parseManualOrder(order({ items: [{ variantId: "x", quantity: 1, price: 10.5 }] }), TODAY)).toEqual({ error: "Price is whole rupees (₹0 or more)." });
    expect(parseManualOrder(order({ pincode: "4110" }), TODAY)).toEqual({ error: "PIN code has 6 digits, or leave it empty." });
  });
});

describe("order sheet cells", () => {
  it("saves costs, clears them with an empty cell, and checks the pickup date", () => {
    expect(parseSheetEdit({ deliveryCost: 85, makingCost: "" }, false, TODAY)).toEqual({ value: { deliveryCost: 85, makingCost: null } });
    expect(parseSheetEdit({ pickupDate: "2026-11-30", notes: "  fragile " }, false, TODAY)).toEqual({ value: { pickupDate: "2026-11-30", notes: "fragile" } });
    expect(parseSheetEdit({ pickupDate: "" }, false, TODAY)).toEqual({ value: { pickupDate: "" } });
    expect(parseSheetEdit({ pickupDate: "2026-02-30" }, false, TODAY)).toEqual({ error: "Choose a pickup date that isn't in the future." });
    expect(parseSheetEdit({ deliveryCost: -1 }, false, TODAY)).toEqual({ error: "Costs are whole rupees, or leave the cell empty." });
  });
  it("lets only WhatsApp orders change the price and payment", () => {
    expect(parseSheetEdit({ sellingPrice: 999, paymentMethod: "cash" }, true, TODAY)).toEqual({ value: { sellingPrice: 999, paymentMethod: "cash" } });
    expect(parseSheetEdit({ sellingPrice: 999 }, false, TODAY)).toEqual({ error: "Website orders keep the amount the customer paid." });
    expect(parseSheetEdit({ paymentMethod: "cash" }, false, TODAY)).toEqual({ error: "Website orders show how Razorpay was paid." });
    expect(parseSheetEdit({}, false, TODAY)).toEqual({ error: "Nothing to save." });
  });
  it("keeps making costs per colour and drops empty ones", () => {
    expect(parseSheetSettings({ defaultDeliveryCost: 80, costs: { "ganesh-gold": 320, "ganesh-red": "" } })).toEqual({ value: { defaultDeliveryCost: 80, costs: { "ganesh-gold": 320 }, adSpend: {} } });
    expect(parseSheetSettings({ costs: { a: 1.5 } })).toEqual({ error: "Making costs are whole rupees." });
    expect(readSheetSettings("not json")).toEqual({ costs: {}, defaultDeliveryCost: 0, adSpend: {} });
    expect(readSheetSettings('{"defaultDeliveryCost":70,"costs":{"a":5}}')).toEqual({ costs: { a: 5 }, defaultDeliveryCost: 70, adSpend: {} });
  });
  it("keeps ad cost per month and refuses anything that isn't a month or whole rupees", () => {
    expect(parseSheetSettings({ adSpend: { "2026-11": 4500, "2026-12": "" } })).toEqual({ value: { costs: {}, defaultDeliveryCost: 0, adSpend: { "2026-11": 4500 } } });
    expect(parseSheetSettings({ adSpend: { "2026-13": 1 } })).toEqual({ error: "Ad cost is saved per month." });
    expect(parseSheetSettings({ adSpend: { "2026-11": 10.5 } })).toEqual({ error: "Ad cost is whole rupees." });
  });
  it("uses India's date", () => {
    expect(indiaToday(new Date("2026-11-30T19:00:00Z"))).toBe("2026-12-01");
    expect(isDay("2023-12-31", TODAY)).toBe(false);
  });
});

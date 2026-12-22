// Checks for the owner's order sheet and WhatsApp orders. No imports, so it can be tested alone.

/** How a WhatsApp or phone order was paid. Website orders get Razorpay's method (upi, card, netbanking, wallet…). */
export const MANUAL_PAYMENT_METHODS = ["upi", "cash", "bank", "cod", "card", "other"] as const;
export type ManualPaymentMethod = typeof MANUAL_PAYMENT_METHODS[number];
const isManualMethod = (value: unknown): value is ManualPaymentMethod => (MANUAL_PAYMENT_METHODS as readonly unknown[]).includes(value);

/** `adSpend`: what the owner paid for ads in each month, by YYYY-MM. */
export type SheetSettings = { costs: Record<string, number>; defaultDeliveryCost: number; adSpend: Record<string, number> };
export const SHEET_DEFAULTS: SheetSettings = { costs: {}, defaultDeliveryCost: 0, adSpend: {} };

export type ManualOrderInput = {
  name: string; phone: string; email: string; address: string; pincode: string; date: string;
  paymentMethod: ManualPaymentMethod; notes: string; takeFromStock: boolean; deliveryCost: number | null;
  items: Array<{ variantId: string; quantity: number; price: number }>;
};

export type SheetEdit = Partial<{ deliveryCost: number | null; makingCost: number | null; pickupDate: string; notes: string; paymentMethod: ManualPaymentMethod; sellingPrice: number }>;

const MAX_RUPEES = 1_000_000;
const text = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";
const rupees = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 && value <= MAX_RUPEES ? value : null;
/** "" or null clears the amount; anything else must be whole rupees. */
const optionalRupees = (value: unknown): number | null | undefined => value === null || value === "" ? null : rupees(value) ?? undefined;

/** A real calendar day, written YYYY-MM-DD, from 2024 up to `today`. */
export function isDay(value: unknown, today: string): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === value && value >= "2024-01-01" && value <= today;
}

/** Today's date in India, YYYY-MM-DD. */
export const indiaToday = (now = new Date()) => new Date(now.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);

export function parseManualOrder(body: unknown, today: string): { error: string } | { value: ManualOrderInput } {
  if (!body || typeof body !== "object") return { error: "Invalid order." };
  const b = body as Record<string, unknown>;
  const name = text(b.name, 160);
  if (name.length < 2) return { error: "Enter the customer's name." };
  const phone = typeof b.phone === "string" ? b.phone.replace(/\D/g, "").slice(-10) : "";
  if (phone.length !== 10) return { error: "Enter a 10-digit mobile number." };
  const email = text(b.email, 190);
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Check the email address, or leave it empty." };
  const address = text(b.address, 500);
  if (address.length < 5) return { error: "Enter the delivery address." };
  const pincode = text(b.pincode, 6);
  if (pincode && !/^\d{6}$/.test(pincode)) return { error: "PIN code has 6 digits, or leave it empty." };
  const date = b.date === undefined || b.date === "" ? today : b.date;
  if (!isDay(date, today)) return { error: "Choose an order date that isn't in the future." };
  if (!isManualMethod(b.paymentMethod)) return { error: "Choose how the customer paid." };
  const deliveryCost = optionalRupees(b.deliveryCost ?? null);
  if (deliveryCost === undefined) return { error: "Delivery cost is whole rupees, or leave it empty." };
  if (!Array.isArray(b.items) || !b.items.length) return { error: "Add at least one murti." };
  if (b.items.length > 20) return { error: "Add up to 20 murtis in one order." };
  const items: ManualOrderInput["items"] = [];
  for (const raw of b.items) {
    const item = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
    const variantId = text(item.variantId, 80), quantity = item.quantity, price = rupees(item.price);
    if (!variantId) return { error: "Choose the murti for every line." };
    if (typeof quantity !== "number" || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 99) return { error: "Quantity is a whole number from 1 to 99." };
    if (price === null) return { error: "Price is whole rupees (₹0 or more)." };
    items.push({ variantId, quantity, price });
  }
  return { value: { name, phone, email, address, pincode, date, paymentMethod: b.paymentMethod, notes: text(b.notes, 500), takeFromStock: b.takeFromStock !== false, deliveryCost, items } };
}

/** One saved cell (or a few) from the order sheet. `manual` allows the fields only WhatsApp orders have. */
export function parseSheetEdit(body: unknown, manual: boolean, today: string): { error: string } | { value: SheetEdit } {
  if (!body || typeof body !== "object") return { error: "Invalid change." };
  const b = body as Record<string, unknown>, edit: SheetEdit = {};
  for (const key of ["deliveryCost", "makingCost"] as const) {
    if (!(key in b)) continue;
    const value = optionalRupees(b[key]);
    if (value === undefined) return { error: "Costs are whole rupees, or leave the cell empty." };
    edit[key] = value;
  }
  if ("pickupDate" in b) {
    if (b.pickupDate !== "" && !isDay(b.pickupDate, today)) return { error: "Choose a pickup date that isn't in the future." };
    edit.pickupDate = b.pickupDate as string;
  }
  if ("notes" in b) edit.notes = text(b.notes, 500);
  if ("paymentMethod" in b) {
    if (!manual) return { error: "Website orders show how Razorpay was paid." };
    if (!isManualMethod(b.paymentMethod)) return { error: "Choose how the customer paid." };
    edit.paymentMethod = b.paymentMethod;
  }
  if ("sellingPrice" in b) {
    if (!manual) return { error: "Website orders keep the amount the customer paid." };
    const price = rupees(b.sellingPrice);
    if (price === null) return { error: "Selling price is whole rupees." };
    edit.sellingPrice = price;
  }
  return Object.keys(edit).length ? { value: edit } : { error: "Nothing to save." };
}

/** Making cost per colour (by colour id), the delivery cost used until the owner types the real one, and ad spend per month. */
export function parseSheetSettings(body: unknown): { error: string } | { value: SheetSettings } {
  if (!body || typeof body !== "object") return { error: "Invalid settings." };
  const b = body as Record<string, unknown>;
  const defaultDeliveryCost = rupees(b.defaultDeliveryCost ?? 0);
  if (defaultDeliveryCost === null) return { error: "Delivery cost is whole rupees." };
  const costs: Record<string, number> = {};
  const raw = b.costs && typeof b.costs === "object" ? Object.entries(b.costs as Record<string, unknown>) : [];
  if (raw.length > 2000) return { error: "Too many colours." };
  for (const [id, value] of raw) {
    if (!id || id.length > 80) continue;
    if (value === null || value === "") continue;
    const cost = rupees(value);
    if (cost === null) return { error: "Making costs are whole rupees." };
    costs[id] = cost;
  }
  const adSpend: Record<string, number> = {};
  const months = b.adSpend && typeof b.adSpend === "object" ? Object.entries(b.adSpend as Record<string, unknown>) : [];
  if (months.length > 240) return { error: "Too many months of ad cost." };
  for (const [month, value] of months) {
    if (value === null || value === "") continue;
    if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) return { error: "Ad cost is saved per month." };
    const spend = rupees(value);
    if (spend === null) return { error: "Ad cost is whole rupees." };
    adSpend[month] = spend;
  }
  return { value: { costs, defaultDeliveryCost, adSpend } };
}

/** Reads saved settings, ignoring anything unexpected. */
export function readSheetSettings(raw: unknown): SheetSettings {
  const parsed = parseSheetSettings(typeof raw === "string" ? (() => { try { return JSON.parse(raw) as unknown; } catch { return null; } })() : raw);
  return "value" in parsed ? parsed.value : SHEET_DEFAULTS;
}

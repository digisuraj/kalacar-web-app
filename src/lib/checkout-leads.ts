import type { RowDataPacket } from "mysql2/promise";
import { addressDb } from "@/lib/catalogue-db";
import { listSteps } from "@/lib/checkout-steps";
import { readRange, type Range } from "@/lib/checkout-step-rules";
import { lineTotal } from "@/lib/pair-offer";
import { listShopProducts } from "@/lib/shop-products";
import { getProductPage } from "@/lib/site-content";
import { DEFAULT_PRODUCT_PAGE, LEAVE_REASON_KEYS, type LeaveReasonKey } from "@/data/site-content";

// Checkouts people started but may not have paid for, and why they left. Owner-only to read.

const REASON_KEYS = new Set<string>(LEAVE_REASON_KEYS);
type LeaveReason = LeaveReasonKey;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const obj = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? value : {}) as Record<string, unknown>;
const str = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";

/** A 10-digit Indian mobile number, without +91 or spaces; "" if it isn't one. */
export function mobileDigits(value: unknown) {
  const digits = str(value, 20).replace(/\D/g, "").replace(/^(?:91|0)(?=\d{10}$)/, "");
  return /^[6-9]\d{9}$/.test(digits) ? digits : "";
}

export type LeadInput = { id: string; name: string; phone: string; email: string; pincode: string; items: { id: string; variantId: string; quantity: number }[] };

export function parseLead(body: unknown): { error: string } | { value: LeadInput } {
  const input = obj(body);
  const id = str(input.id, 36), name = str(input.name, 160), phone = mobileDigits(input.phone);
  if (!UUID.test(id)) return { error: "Invalid checkout." };
  if (name.length < 2 || !phone) return { error: "A name and a 10-digit mobile number are needed." };
  const items = (Array.isArray(input.items) ? input.items : []).slice(0, 20).map(item => ({ id: str(obj(item).id, 64), variantId: str(obj(item).variantId, 64), quantity: Number(obj(item).quantity) }))
    .filter(item => item.id && Number.isSafeInteger(item.quantity) && item.quantity >= 1 && item.quantity <= 20);
  if (!items.length) return { error: "The bag is empty." };
  const email = str(input.email, 190).toLowerCase();
  return { value: { id, name, phone, email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : "", pincode: /^[1-9]\d{5}$/.test(str(input.pincode, 6)) ? str(input.pincode, 6) : "", items } };
}

/** Saves or updates the lead. Item names and prices come from the catalogue, not from the browser. */
export async function saveLead(lead: LeadInput) {
  const products = await listShopProducts();
  const lines = lead.items.flatMap(item => {
    const product = products.find(p => p.id === item.id);
    const colour = product?.variants.find(v => v.id === item.variantId) ?? product?.variants[0];
    return product && colour ? [{ name: product.name, colour: colour.name, quantity: item.quantity, price: colour.price, total: lineTotal(colour.price, item.quantity, product.pairOffer) }] : [];
  });
  if (!lines.length) return;
  const total = lines.reduce((sum, line) => sum + line.total, 0);
  const db = await addressDb();
  await db.execute(`INSERT INTO kalacar_checkout_leads (id,name,phone,email,pincode,items,total) VALUES (?,?,?,?,?,?,?)
    ON DUPLICATE KEY UPDATE name=VALUES(name), phone=VALUES(phone), email=VALUES(email), pincode=VALUES(pincode), items=VALUES(items), total=VALUES(total)`,
  [lead.id, lead.name, lead.phone, lead.email, lead.pincode, JSON.stringify(lines.map(({ name, colour, quantity, price }) => ({ name, colour, quantity, price }))), total]);
}

export function parseFeedback(body: unknown): { error: string } | { value: { leadId: string | null; reasons: LeaveReason[]; other: string; source: string } } {
  const input = obj(body);
  const reasons = [...new Set((Array.isArray(input.reasons) ? input.reasons : []).filter((key): key is LeaveReason => typeof key === "string" && REASON_KEYS.has(key)))];
  const other = str(input.other, 300);
  if (!reasons.length && !other) return { error: "Choose a reason." };
  const leadId = str(input.leadId, 36);
  return { value: { leadId: UUID.test(leadId) ? leadId : null, reasons, other, source: ["back", "payment", "mouse", "site"].includes(str(input.source, 20)) ? str(input.source, 20) : "" } };
}

export async function saveFeedback(value: { leadId: string | null; reasons: string[]; other: string; source: string }) {
  const db = await addressDb();
  await db.execute("INSERT INTO kalacar_checkout_feedback (lead_id,reasons,other,source) VALUES (?,?,?,?)", [value.leadId, JSON.stringify(value.reasons), value.other, value.source]);
}

type LeadRow = RowDataPacket & { id: string; name: string; phone: string; email: string; pincode: string; items: unknown; total: number; contacted: number; created_at: Date; updated_at: Date };
type OrderRow = RowDataPacket & { id: string; phone: string; status: string; created_at: Date };
type FeedbackRow = RowDataPacket & { id: number; lead_id: string | null; reasons: unknown; other: string; source: string; created_at: Date };
const PAID = new Set(["paid", "paid_after_cancel"]);
const json = (value: unknown) => typeof value === "string" ? JSON.parse(value) as unknown : value;

/**
 * Checkouts in the chosen days (the last 30 if none are chosen), newest first, each matched to an order from the same mobile number:
 * "paid", "unpaid" (an order was placed but not paid) or "none" (left before paying).
 */
export async function listLeads(range: Range = readRange(null, null)!) {
  const db = await addressDb(), between = [range.fromSeconds, range.toSeconds];
  await addUnpaidOrdersAsLeads();
  const [leads] = await db.query<LeadRow[]>("SELECT * FROM kalacar_checkout_leads WHERE updated_at >= NOW() - INTERVAL ? SECOND AND updated_at < NOW() - INTERVAL ? SECOND ORDER BY updated_at DESC LIMIT 2000", between);
  const [orders] = await db.query<OrderRow[]>("SELECT id,phone,status,created_at FROM kalacar_orders WHERE created_at > NOW() - INTERVAL ? SECOND", [range.fromSeconds + 3 * 86_400]);
  const [feedback] = await db.query<FeedbackRow[]>("SELECT * FROM kalacar_checkout_feedback WHERE created_at >= NOW() - INTERVAL ? SECOND AND created_at < NOW() - INTERVAL ? SECOND ORDER BY created_at DESC LIMIT 2000", between);
  const matched = leads.map(lead => {
    const mine = orders.filter(order => mobileDigits(order.phone) === lead.phone && order.created_at.getTime() >= lead.created_at.getTime() - 3_600_000);
    const paid = mine.find(order => PAID.has(order.status));
    const order = paid ?? mine.sort((a, b) => b.created_at.getTime() - a.created_at.getTime())[0];
    return { id: lead.id, name: lead.name, phone: lead.phone, email: lead.email, pincode: lead.pincode, items: json(lead.items), total: lead.total, contacted: Boolean(lead.contacted), createdAt: lead.created_at.toISOString(), updatedAt: lead.updated_at.toISOString(), outcome: paid ? "paid" : order ? "unpaid" : "none", orderId: order?.id ?? null };
  });
  // Extra detail only: if it can't be read, the checkouts still show.
  const steps = await listSteps(range, new Set(matched.filter(lead => lead.outcome === "paid").map(lead => lead.id))).catch(() => null);
  const byVisit = new Map(steps?.journeys.map(visit => [visit.id, visit]));
  const named = new Set(matched.map(lead => lead.id));
  return {
    leads: matched.map(lead => ({ ...lead, journey: byVisit.get(lead.id) ?? null })),
    // Checkouts opened without a name and number, so there is no one to message.
    unnamed: (steps?.journeys ?? []).filter(visit => !named.has(visit.id) && !visit.reached.includes("paid")).slice(0, 500),
    steps: steps?.summary ?? null,
    feedback: feedback.map(row => ({ id: row.id, leadId: row.lead_id, reasons: json(row.reasons) as string[], other: row.other, source: row.source, createdAt: row.created_at.toISOString() })),
    // The owner's own words for each reason, as shoppers saw them.
    reasons: (await getProductPage().catch(() => DEFAULT_PRODUCT_PAGE)).leaveSurvey.reasons.map(({ key, label }) => ({ key, label })),
  };
}

const UNPAID = "status IN ('payment_pending','payment_failed','payment_setup_failed','payment_cancelled','cancelled')";
type UnpaidOrderRow = RowDataPacket & { id: string; customer_name: string; phone: string; email: string; pincode: string; amount: number; created_at: Date };

/**
 * Unpaid and cancelled orders belong with the checkouts, not with Orders. One that no checkout row
 * already covers (same mobile, started up to a day before) gets a row of its own, kept as the order's id.
 * It is marked as emailed: the order sends its own "not paid" email.
 */
async function addUnpaidOrdersAsLeads() {
  const db = await addressDb();
  const [orders] = await db.query<UnpaidOrderRow[]>(`SELECT id,customer_name,phone,email,pincode,amount,created_at FROM kalacar_orders WHERE ${UNPAID} AND created_at > NOW() - INTERVAL 30 DAY`);
  if (!orders.length) return;
  const [leads] = await db.query<(RowDataPacket & { id: string; phone: string; created_at: Date })[]>("SELECT id,phone,created_at FROM kalacar_checkout_leads WHERE created_at > NOW() - INTERVAL 32 DAY");
  for (const order of orders) {
    const phone = mobileDigits(order.phone) || order.phone.replace(/\D/g, "").slice(-10);
    if (phone.length !== 10) continue;
    const placed = order.created_at.getTime();
    if (leads.some(lead => lead.id === order.id || (lead.phone === phone && lead.created_at.getTime() >= placed - 86_400_000 && lead.created_at.getTime() <= placed + 3_600_000))) continue;
    const [items] = await db.execute<(RowDataPacket & { product_name: string; variant_name: string | null; unit_price: number; quantity: number })[]>("SELECT product_name,variant_name,unit_price,quantity FROM kalacar_order_items WHERE order_id=? ORDER BY id", [order.id]);
    const lines = items.map(item => ({ name: item.product_name, colour: item.variant_name ?? "Standard", quantity: Number(item.quantity), price: Number(item.unit_price) }));
    await db.execute("INSERT IGNORE INTO kalacar_checkout_leads (id,name,phone,email,pincode,items,total,created_at,updated_at,emailed_at) VALUES (?,?,?,?,?,?,?,?,?,UTC_TIMESTAMP())",
      [order.id, order.customer_name.slice(0, 160), phone, order.email.slice(0, 190), /^\d{6}$/.test(order.pincode) ? order.pincode : "", JSON.stringify(lines), Number(order.amount), order.created_at, order.created_at]);
  }
}

export async function markLeadContacted(id: string, contacted: boolean) {
  if (!UUID.test(id)) return false;
  const db = await addressDb();
  const [result] = await db.execute("UPDATE kalacar_checkout_leads SET contacted=?, updated_at=updated_at WHERE id=?", [contacted ? 1 : 0, id]);
  return (result as { affectedRows?: number }).affectedRows === 1;
}

import type { RowDataPacket } from "mysql2/promise";
import { addressDb } from "@/lib/catalogue-db";
import { emailEnabled, sendEmail } from "@/lib/mailer";
import { buildOwnerLeadEmail, buildOwnerOrderEmail, type OwnerOrderKind } from "@/lib/email-templates";
import { fillMessage, getMessageTemplates, orderMessageValues } from "@/lib/order-messages";

// Emails to the owner about each new order: paid ones, and ones that ended without payment. Each has the
// customer's details and a ready WhatsApp message for them. A failed email never affects the order.

const ROW = "owner_emails";
export const MAX_OWNER_EMAILS = 5;
/** `left`: someone typed their details at checkout but left without placing an order. */
export type OwnerEmailSettings = { emails: string[]; paid: boolean; unpaid: boolean; left: boolean };
export const DEFAULT_OWNER_EMAILS: OwnerEmailSettings = { emails: [], paid: true, unpaid: true, left: true };
const EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]+$/;

/** Emails can come as a list or as one comma-separated line. Refuses a typo instead of silently dropping it. */
export function parseOwnerEmails(input: unknown): { value: OwnerEmailSettings } | { error: string } {
  const body = (input && typeof input === "object" && !Array.isArray(input) ? input : {}) as Record<string, unknown>;
  const raw = Array.isArray(body.emails) ? body.emails.filter((item): item is string => typeof item === "string") : typeof body.emails === "string" ? body.emails.split(/[,;\n]/) : [];
  const emails = [...new Set(raw.map(item => item.trim().toLowerCase()).filter(Boolean))];
  const wrong = emails.find(email => email.length > 190 || !EMAIL.test(email));
  if (wrong) return { error: `“${wrong.slice(0, 60)}” isn't an email address. Separate addresses with commas.` };
  if (emails.length > MAX_OWNER_EMAILS) return { error: `Add up to ${MAX_OWNER_EMAILS} email addresses.` };
  return { value: { emails, paid: body.paid !== false, unpaid: body.unpaid !== false, left: body.left !== false } };
}

export async function getOwnerEmails(): Promise<OwnerEmailSettings> {
  const db = await addressDb();
  const [rows] = await db.execute<(RowDataPacket & { value: unknown })[]>("SELECT value FROM kalacar_settings WHERE name=?", [ROW]);
  const raw = rows[0]?.value;
  if (raw === undefined) return DEFAULT_OWNER_EMAILS;
  const parsed = parseOwnerEmails(typeof raw === "string" ? JSON.parse(raw) as unknown : raw);
  return "value" in parsed ? parsed.value : DEFAULT_OWNER_EMAILS;
}

export async function saveOwnerEmails(value: OwnerEmailSettings) {
  const db = await addressDb();
  await db.execute("INSERT INTO kalacar_settings (name,value) VALUES (?,?) ON DUPLICATE KEY UPDATE value=VALUES(value)", [ROW, JSON.stringify(value)]);
}

/** Indian 10-digit numbers get 91; other numbers must already include a country code. Same rule as the dashboard. */
export function whatsappDigits(phone: string) {
  const digits = phone.replace(/\D/g, "").replace(/^0+/, "");
  if (digits.length === 10) return `91${digits}`;
  return digits.length >= 11 && digits.length <= 15 ? digits : "";
}

type OrderRow = RowDataPacket & { id: string; amount: number; status: string; customer_name: string; email: string; phone: string; address: string; pincode: string; gift_wrap: number; gift_wrap_price: number; coupon_code: string | null; discount: number; pair_saving: number; cancel_reason: string | null; razorpay_payment_id: string | null; created_at: Date };
type ItemRow = RowDataPacket & { product_name: string; variant_name: string | null; unit_price: number; quantity: number };

/** Paid: when an order is first paid. Unpaid: when an order is cancelled by the customer or after an hour unpaid. Never throws. */
export async function emailOwnersAboutOrder(orderId: string, kind: OwnerOrderKind) {
  try {
    if (!emailEnabled()) return;
    const settings = await getOwnerEmails();
    if (!settings.emails.length || !settings[kind]) return;
    const db = await addressDb();
    const [orders] = await db.execute<OrderRow[]>("SELECT id,amount,status,customer_name,email,phone,address,pincode,gift_wrap,gift_wrap_price,coupon_code,discount,pair_saving,cancel_reason,razorpay_payment_id,created_at FROM kalacar_orders WHERE id=?", [orderId]);
    const order = orders[0];
    if (!order) return;
    const [items] = await db.execute<ItemRow[]>("SELECT product_name,variant_name,unit_price,quantity FROM kalacar_order_items WHERE order_id=? ORDER BY id", [orderId]);
    const lines = items.map(item => ({ name: item.product_name, variant: item.variant_name && item.variant_name !== "Standard" ? item.variant_name : "", price: Number(item.unit_price), quantity: Number(item.quantity) }));
    const templates = await getMessageTemplates();
    const template = kind === "paid" ? templates.unfulfilled : templates.unpaid;
    const message = fillMessage(template.whatsapp, orderMessageValues({ id: order.id, customerName: order.customer_name, total: Number(order.amount), items: lines }, kind === "paid" ? "Paid" : "Not paid")).trim();
    const number = whatsappDigits(order.phone);
    const email = buildOwnerOrderEmail(kind, {
      orderId: order.id, name: order.customer_name, email: order.email, phone: order.phone, address: order.address, pincode: order.pincode, total: Number(order.amount), placedAt: order.created_at,
      items: lines, giftWrapPrice: order.gift_wrap ? Number(order.gift_wrap_price) : null, couponCode: order.coupon_code ?? "", discount: Number(order.discount ?? 0), pairSaving: Number(order.pair_saving ?? 0), viewLink: null,
    }, {
      status: order.status, reason: order.cancel_reason ?? "", paymentTried: Boolean(order.razorpay_payment_id),
      whatsapp: message, whatsappLink: number && message ? `https://wa.me/${number}?text=${encodeURIComponent(message)}` : "",
      dashboardLink: `https://admin.kalacar.in/orders/${order.id}`,
    });
    await sendEmail({ to: settings.emails.join(", "), ...email });
  } catch (error) { console.error("Owner order email failed:", error instanceof Error ? error.message : "unknown error"); }
}

type LeadRow = RowDataPacket & { id: string; name: string; phone: string; email: string; pincode: string; items: unknown; total: number; created_at: Date; updated_at: Date };
/** How long after the last keystroke a checkout counts as left. */
export const LEFT_AFTER_MINUTES = 30;

/**
 * Emails the owner about checkouts left without an order: details typed in the last 3 hours, untouched for
 * 30 minutes, and no order from that mobile number since. Each checkout is emailed once. Never throws.
 */
export async function emailOwnersAboutLeftCheckouts() {
  try {
    if (!emailEnabled()) return;
    const settings = await getOwnerEmails();
    if (!settings.emails.length || !settings.left) return;
    const db = await addressDb();
    const [leads] = await db.query<LeadRow[]>(`SELECT id,name,phone,email,pincode,items,total,created_at,updated_at FROM kalacar_checkout_leads
      WHERE emailed_at IS NULL AND updated_at < NOW() - INTERVAL ${LEFT_AFTER_MINUTES} MINUTE AND updated_at > NOW() - INTERVAL 3 HOUR ORDER BY updated_at LIMIT 10`);
    if (!leads.length) return;
    const [orders] = await db.query<(RowDataPacket & { phone: string; created_at: Date })[]>("SELECT phone,created_at FROM kalacar_orders WHERE created_at > NOW() - INTERVAL 5 HOUR");
    const templates = await getMessageTemplates();
    for (const lead of leads) {
      // Claim it first, so two servers never send the same email.
      const [claim] = await db.execute("UPDATE kalacar_checkout_leads SET emailed_at=UTC_TIMESTAMP(), updated_at=updated_at WHERE id=? AND emailed_at IS NULL", [lead.id]);
      if ((claim as { affectedRows?: number }).affectedRows !== 1) continue;
      // An order from the same number gets its own paid or unpaid email instead.
      if (orders.some(order => order.phone.replace(/\D/g, "").endsWith(lead.phone) && order.created_at.getTime() >= lead.created_at.getTime() - 3_600_000)) continue;
      const raw = typeof lead.items === "string" ? JSON.parse(lead.items) as unknown : lead.items;
      const items = (Array.isArray(raw) ? raw : []).map(item => item as { name: string; colour: string; quantity: number; price: number });
      const message = fillMessage(templates.abandoned.whatsapp, orderMessageValues({ id: lead.id, customerName: lead.name, total: Number(lead.total), items: items.map(item => ({ name: item.name, variant: item.colour === "Standard" ? "" : item.colour, price: item.price, quantity: item.quantity })) }, "Left checkout")).trim();
      const number = whatsappDigits(lead.phone);
      const email = buildOwnerLeadEmail({
        name: lead.name, phone: lead.phone, email: lead.email, pincode: lead.pincode, total: Number(lead.total), at: lead.updated_at,
        items: items.map(item => ({ name: item.name, variant: item.colour === "Standard" ? "" : item.colour, price: item.price, quantity: item.quantity })),
        whatsapp: message, whatsappLink: number && message ? `https://wa.me/${number}?text=${encodeURIComponent(message)}` : "", dashboardLink: "https://admin.kalacar.in/checkouts",
      });
      await sendEmail({ to: settings.emails.join(", "), ...email });
    }
  } catch (error) { console.error("Left checkout email failed:", error instanceof Error ? error.message : "unknown error"); }
}

/** A sample "not paid" email to the owner's addresses, so they can check emails arrive. Says why it couldn't send. */
export async function sendOwnerTestEmail(): Promise<{ ok: true; to: string[] } | { ok: false; error: string }> {
  if (!emailEnabled()) return { ok: false, error: "The server has no mailbox set up, so no email can be sent. Add SMTP_HOST, SMTP_USER and SMTP_PASSWORD in Hostinger → Environment variables, then redeploy." };
  const settings = await getOwnerEmails();
  if (!settings.emails.length) return { ok: false, error: "Add at least one email address above and save it first." };
  const templates = await getMessageTemplates();
  const sample = { id: "00000000-test-4000-8000-000000000000", customerName: "Test Customer", total: 699, items: [{ name: "Cute Krishna Holding Bansuri", variant: "", price: 699, quantity: 1 }] };
  const message = fillMessage(templates.unpaid.whatsapp, orderMessageValues(sample, "Not paid")).trim();
  const email = buildOwnerOrderEmail("unpaid", {
    orderId: sample.id, name: "Test Customer", email: "test@example.com", phone: "9876543210", address: "This is a test email from your dashboard. No order was placed.", pincode: "000000", total: 699, placedAt: new Date(),
    items: sample.items, giftWrapPrice: null, couponCode: "", discount: 0, viewLink: null,
  }, { status: "cancelled", reason: "Test email", paymentTried: false, whatsapp: message, whatsappLink: "", dashboardLink: "https://admin.kalacar.in/orders" });
  const sent = await sendEmail({ to: settings.emails.join(", "), ...email, subject: `[Test] ${email.subject}` });
  return sent ? { ok: true, to: settings.emails } : { ok: false, error: "The mail server refused the email. Check the SMTP password and port in Hostinger, then try again." };
}

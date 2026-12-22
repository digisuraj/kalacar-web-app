import { createHash } from "node:crypto";
import type { RowDataPacket } from "mysql2/promise";
import { addressDb, findOrder } from "@/lib/catalogue-db";
import { clientIp } from "@/lib/rate-limit";
import { getTracking } from "@/lib/tracking";

// Tells Meta about each paid order from the server (Conversions API), so a sale still counts when the buyer
// pays in a UPI app and never comes back to the shop. The browser's Pixel sends the same Purchase with the
// same event ID (see tracking-tags.tsx), and Meta keeps only one of the two.
// Off until META_CAPI_TOKEN is set. A failure here never affects the order.

const GRAPH_VERSION = "v25.0";
const RETRY_AFTER_MS = [0, 3_000, 20_000];

export type MetaSignals = { fbp: string; fbc: string; ip: string; userAgent: string };
export type PaidOrder = { id: string; userId: string | null; amount: number; customer: { name: string; email: string; phone: string }; pincode?: string; items: { id: string; price: number; quantity: number }[] };

type MetaEnv = Partial<Record<"META_CAPI_TOKEN" | "META_CAPI_TEST_CODE" | "RAZORPAY_KEY_ID" | "NEXT_PUBLIC_SITE_URL", string>>;

/** Null when nothing should be sent. Razorpay test payments are only sent while a test code is set, so they never count as sales. */
export function metaPurchaseConfig(env: MetaEnv = process.env as MetaEnv): { token: string; testCode: string; site: string } | null {
  const token = env.META_CAPI_TOKEN?.trim() ?? "", testCode = env.META_CAPI_TEST_CODE?.trim() ?? "";
  if (!token || (!testCode && !env.RAZORPAY_KEY_ID?.startsWith("rzp_live_"))) return null;
  return { token, testCode, site: (env.NEXT_PUBLIC_SITE_URL || "https://kalacar.in").replace(/\/+$/, "") };
}

const hash = (value: string) => createHash("sha256").update(value).digest("hex");
/** Meta matches scrambled details only if they were written the same way first: lower case, phone with country code. */
const hashed = (value: string) => value ? [hash(value)] : undefined;
export function metaPhone(phone: string) {
  const digits = phone.replace(/\D/g, "").replace(/^0+/, "");
  return digits.length === 10 ? `91${digits}` : digits.length >= 11 && digits.length <= 15 ? digits : "";
}

export function buildPurchaseEvent(order: PaidOrder, signals: MetaSignals | null, site: string, now = Date.now()) {
  const [first = "", ...rest] = order.customer.name.trim().toLowerCase().split(/\s+/);
  return {
    event_name: "Purchase",
    event_time: Math.floor(now / 1000),
    // Must stay the same as the Pixel's eventID in tracking-tags.tsx, or every sale counts twice.
    event_id: `purchase-${order.id}`,
    action_source: "website",
    event_source_url: `${site}/order-confirmed`,
    user_data: {
      em: hashed(order.customer.email.trim().toLowerCase()), ph: hashed(metaPhone(order.customer.phone)),
      fn: hashed(first), ln: hashed(rest.at(-1) ?? ""), zp: hashed(order.pincode?.trim() ?? ""), country: hashed("in"),
      external_id: hashed(order.userId ?? ""),
      fbp: signals?.fbp || undefined, fbc: signals?.fbc || undefined,
      client_ip_address: signals?.ip || undefined, client_user_agent: signals?.userAgent || undefined,
    },
    custom_data: {
      currency: "INR", value: order.amount, order_id: order.id, content_type: "product",
      content_ids: order.items.map(item => item.id),
      contents: order.items.map(item => ({ id: item.id, quantity: item.quantity, item_price: item.price })),
      num_items: order.items.reduce((sum, item) => sum + item.quantity, 0),
    },
  };
}

/** The Pixel's own cookies and the browser's details, which let Meta match the sale to an ad click. */
export function readSignals(request: Request): MetaSignals {
  const cookies = new Map((request.headers.get("cookie") ?? "").split(";").map(part => { const at = part.indexOf("="); return [part.slice(0, at).trim(), part.slice(at + 1).trim()] as const; }));
  const cookie = (name: string) => { const value = cookies.get(name) ?? ""; return value.length <= 600 && /^fb\.\d\.\d{10,16}\.[\w.-]+$/.test(value) ? value : ""; };
  const ip = clientIp(request);
  return { fbp: cookie("_fbp"), fbc: cookie("_fbc"), ip: /^[0-9a-f.:]{3,45}$/i.test(ip) ? ip : "", userAgent: (request.headers.get("user-agent") ?? "").slice(0, 500) };
}

/** Kept only until the order is paid and reported; rows for orders never paid are removed after 3 days. */
export async function saveMetaSignals(orderId: string, request: Request) {
  if (!metaPurchaseConfig()) return;
  const { fbp, fbc, ip, userAgent } = readSignals(request);
  const db = await addressDb();
  await db.execute("DELETE FROM kalacar_meta_signals WHERE created_at < NOW() - INTERVAL 3 DAY");
  await db.execute("INSERT INTO kalacar_meta_signals (order_id,fbp,fbc,ip,user_agent) VALUES (?,?,?,?,?) ON DUPLICATE KEY UPDATE fbp=VALUES(fbp),fbc=VALUES(fbc),ip=VALUES(ip),user_agent=VALUES(user_agent)", [orderId, fbp, fbc, ip, userAgent]);
}

/** Posts one event. "retry" for network trouble or Meta being down, "refused" when trying again can't help. */
export async function postToMeta(pixelId: string, token: string, testCode: string, event: object, send: typeof fetch = fetch): Promise<"sent" | "retry" | "refused"> {
  try {
    const response = await send(`https://graph.facebook.com/${GRAPH_VERSION}/${pixelId}/events`, {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({ data: [event], access_token: token, ...(testCode ? { test_event_code: testCode } : {}) }),
    });
    if (response.ok) return "sent";
    const result = await response.json().catch(() => null) as { error?: { message?: string; code?: number } } | null;
    // Meta's message can repeat part of the token, so it is never logged as it came.
    console.error(`Meta purchase not accepted: HTTP ${response.status}, code ${result?.error?.code ?? "unknown"}, ${(result?.error?.message ?? "").replaceAll(token, "[token]").slice(0, 200)}`);
    return response.status >= 500 || response.status === 429 ? "retry" : "refused";
  } catch (error) {
    console.error("Meta purchase not sent:", error instanceof Error ? error.name : "unknown error");
    return "retry";
  }
}

/** Runs once, when an order first becomes paid. */
export async function reportPurchaseToMeta(orderId: string) {
  const config = metaPurchaseConfig();
  if (!config) return;
  const { metaPixelId } = await getTracking();
  if (!metaPixelId) return;
  const order = await findOrder(orderId);
  if (!order || order.status !== "paid") return;
  const db = await addressDb();
  const [rows] = await db.execute<(RowDataPacket & { pincode: string; fbp: string | null; fbc: string | null; ip: string | null; user_agent: string | null })[]>("SELECT o.pincode,s.fbp,s.fbc,s.ip,s.user_agent FROM kalacar_orders o LEFT JOIN kalacar_meta_signals s ON s.order_id=o.id WHERE o.id=?", [orderId]);
  const row = rows[0];
  const event = buildPurchaseEvent({ ...order, pincode: row?.pincode }, row ? { fbp: row.fbp ?? "", fbc: row.fbc ?? "", ip: row.ip ?? "", userAgent: row.user_agent ?? "" } : null, config.site);
  for (const wait of RETRY_AFTER_MS) {
    if (wait) await new Promise(resolve => setTimeout(resolve, wait));
    const result = await postToMeta(metaPixelId, config.token, config.testCode, event);
    if (result === "sent") console.info(`Meta purchase sent for order ${orderId.slice(0, 8).toUpperCase()}`);
    if (result !== "retry") break;
  }
  await db.execute("DELETE FROM kalacar_meta_signals WHERE order_id=?", [orderId]);
}

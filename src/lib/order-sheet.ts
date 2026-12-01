import type { RowDataPacket } from "mysql2/promise";
import { addressDb } from "@/lib/catalogue-db";
import { readSheetSettings, type SheetEdit, type SheetSettings } from "@/lib/order-sheet-rules";

// The owner's order sheet: paid orders with costs, pickup, tracking and profit. Read and changed only from the dashboard.

/** Orders that count as sales. Unpaid and cancelled orders stay in Orders only. */
const SOLD = "status IN ('paid','paid_after_cancel','refunded')";

export async function getSheetSettings(): Promise<SheetSettings> {
  const db = await addressDb();
  const [rows] = await db.execute<(RowDataPacket & { value: unknown })[]>("SELECT value FROM kalacar_settings WHERE name='order_sheet'");
  return readSheetSettings(rows[0]?.value);
}

export async function saveSheetSettings(value: SheetSettings) {
  const db = await addressDb();
  await db.execute("INSERT INTO kalacar_settings (name,value) VALUES ('order_sheet',?) ON DUPLICATE KEY UPDATE value=VALUES(value)", [JSON.stringify(value)]);
}

type SheetOrderRow = RowDataPacket & {
  id: string; created_at: Date; customer_name: string; phone: string; address: string; pincode: string; amount: number; refund_amount: number | null;
  status: string; fulfillment_status: string; tracking_courier: string | null; tracking_id: string | null; source: string; payment_method: string | null;
  pickup: string | null; delivery_cost: number | null; making_cost: number | null; owner_notes: string | null;
};
type SheetItemRow = RowDataPacket & { order_id: string; product_name: string; variant_id: string | null; variant_name: string | null; unit_price: number; unit_cost: number | null; quantity: number };

/** Newest first. Each item's making cost is the one saved with the order, or else today's cost for that colour. */
export async function listSheetRows(settings: SheetSettings) {
  const db = await addressDb();
  const [orders] = await db.query<SheetOrderRow[]>(`SELECT id,created_at,customer_name,phone,address,pincode,amount,refund_amount,status,fulfillment_status,tracking_courier,tracking_id,source,payment_method,
    DATE_FORMAT(pickup_date,'%Y-%m-%d') AS pickup,delivery_cost,making_cost,owner_notes FROM kalacar_orders WHERE ${SOLD} ORDER BY created_at DESC LIMIT 2000`);
  const [items] = orders.length ? await db.query<SheetItemRow[]>("SELECT order_id,product_name,variant_id,variant_name,unit_price,unit_cost,quantity FROM kalacar_order_items WHERE order_id IN (?) ORDER BY id", [orders.map(order => order.id)]) : [[] as SheetItemRow[]];
  return orders.map(order => ({
    id: order.id, date: order.created_at, customer: order.customer_name, phone: order.phone, address: order.address, pincode: order.pincode,
    items: items.filter(item => item.order_id === order.id).map(item => ({
      name: item.product_name, variant: item.variant_name && item.variant_name !== "Standard" ? item.variant_name : "", quantity: Number(item.quantity), price: Number(item.unit_price),
      cost: item.unit_cost !== null ? Number(item.unit_cost) : item.variant_id && item.variant_id in settings.costs ? settings.costs[item.variant_id] : null,
    })),
    sellingPrice: Number(order.amount), refund: Number(order.refund_amount ?? 0), status: order.status, fulfillmentStatus: order.fulfillment_status,
    trackingCourier: order.tracking_courier ?? "", trackingId: order.tracking_id ?? "", source: order.source === "manual" ? "manual" : "website",
    paymentMethod: order.payment_method ?? "", pickupDate: order.pickup ?? "",
    deliveryCost: order.delivery_cost === null ? null : Number(order.delivery_cost), makingCost: order.making_cost === null ? null : Number(order.making_cost), notes: order.owner_notes ?? "",
  }));
}

/** Whether the order is in the sheet, and whether it was a WhatsApp order (its price and payment can be changed). */
export async function sheetOrderSource(id: string): Promise<"website" | "manual" | null> {
  const db = await addressDb();
  const [rows] = await db.execute<(RowDataPacket & { source: string })[]>(`SELECT source FROM kalacar_orders WHERE id=? AND ${SOLD}`, [id]);
  return rows[0] ? rows[0].source === "manual" ? "manual" : "website" : null;
}

export async function updateSheetRow(id: string, edit: SheetEdit) {
  const columns: Record<keyof SheetEdit, string> = { deliveryCost: "delivery_cost", makingCost: "making_cost", pickupDate: "pickup_date", notes: "owner_notes", paymentMethod: "payment_method", sellingPrice: "amount" };
  const keys = Object.keys(edit) as (keyof SheetEdit)[];
  const values = keys.map(key => (key === "pickupDate" || key === "notes" ? edit[key] || null : edit[key] ?? null) as string | number | null);
  const db = await addressDb();
  await db.execute(`UPDATE kalacar_orders SET ${keys.map(key => `${columns[key]}=?`).join(",")} WHERE id=? AND ${SOLD}`, [...values, id]);
  void import("@/lib/realtime").then(live => live.announceOrder(id, false)).catch(() => undefined);
}

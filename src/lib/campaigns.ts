import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { addressDb } from "@/lib/catalogue-db";
import { UNNAMED_META, parseVisit, visitCode, type CampaignEdit, type VisitStep } from "@/lib/visit-rules";

// Results per ad: visitors and their steps come from the shop pages, orders and sales from the orders. Owner-only to read.
const SOLD = "status IN ('paid','paid_after_cancel','refunded')";
const STEP_COLUMNS: Record<Exclude<VisitStep, "visit">, string> = { product: "product_at", bag: "bag_at", checkout: "checkout_at", whatsapp: "whatsapp_at" };

/** One row per visitor and ad. Steps can arrive in any order, and each is recorded once. */
export async function saveVisit(visit: NonNullable<ReturnType<typeof parseVisit>>) {
  const db = await addressDb();
  await db.execute("INSERT IGNORE INTO kalacar_visits (id,code,campaign) VALUES (?,?,?)", [visit.id, visit.code, visit.campaign]);
  if (visit.step !== "visit") await db.execute(`UPDATE kalacar_visits SET ${STEP_COLUMNS[visit.step]}=COALESCE(${STEP_COLUMNS[visit.step]},CURRENT_TIMESTAMP) WHERE id=?`, [visit.id]);
}

/** Notes the ad on a new order. */
export async function creditOrder(orderId: string, visit: unknown) {
  const code = visit && typeof visit === "object" ? visitCode((visit as { code?: unknown }).code) : "";
  if (!code) return;
  const db = await addressDb();
  await db.execute("UPDATE kalacar_orders SET ad_code=? WHERE id=? AND ad_code IS NULL", [code, orderId]);
}

type VisitRow = RowDataPacket & { code: string; campaign: string; visitors: number; product: number; bag: number; checkout: number; whatsapp: number };
type OrderRow = RowDataPacket & { code: string | null; orders: number; sales: string | number };
type SavedRow = RowDataPacket & { code: string; name: string; campaign: string; path: string; spend: number | null; hidden: number };

/** Every ad with visits, orders or a saved name. days = 0 means all time. Orders without an ad are returned apart. */
export async function listCampaigns(days: number) {
  const db = await addressDb();
  const since = days ? "AND created_at > NOW() - INTERVAL ? DAY" : "", values = days ? [days] : [];
  const [visits] = await db.query<VisitRow[]>(`SELECT code, MAX(campaign) AS campaign, COUNT(*) AS visitors, COUNT(product_at) AS product, COUNT(bag_at) AS bag, COUNT(checkout_at) AS checkout, COUNT(whatsapp_at) AS whatsapp
    FROM kalacar_visits WHERE 1=1 ${since} GROUP BY code`, values);
  const [orders] = await db.query<OrderRow[]>(`SELECT ad_code AS code, COUNT(*) AS orders, SUM(amount) - SUM(COALESCE(refund_amount,0)) AS sales
    FROM kalacar_orders WHERE ${SOLD} AND source='website' ${since} GROUP BY ad_code`, values);
  const [saved] = await db.query<SavedRow[]>("SELECT code,name,campaign,path,spend,hidden FROM kalacar_campaigns");
  const codes = [...new Set([...saved.map(row => row.code), ...visits.map(row => row.code), ...orders.flatMap(row => row.code ?? [])])];
  const other = orders.find(row => row.code === null);
  return {
    ads: codes.map(code => {
      const own = saved.find(row => row.code === code), seen = visits.find(row => row.code === code), sold = orders.find(row => row.code === code);
      return {
        code, name: own?.name || (code === UNNAMED_META ? "Instagram or Facebook, no ad name" : code), campaign: own?.campaign || seen?.campaign || "", path: own?.path || "/",
        spend: own?.spend == null ? null : Number(own.spend), hidden: Boolean(own?.hidden), named: code !== UNNAMED_META,
        visitors: Number(seen?.visitors ?? 0), product: Number(seen?.product ?? 0), bag: Number(seen?.bag ?? 0), checkout: Number(seen?.checkout ?? 0), whatsapp: Number(seen?.whatsapp ?? 0),
        orders: Number(sold?.orders ?? 0), sales: Number(sold?.sales ?? 0),
      };
    }).sort((a, b) => b.orders - a.orders || b.visitors - a.visitors || a.name.localeCompare(b.name)),
    other: { orders: Number(other?.orders ?? 0), sales: Number(other?.sales ?? 0) },
  };
}

/** Saves a new ad. False if an ad with that name was already saved. */
export async function addCampaign(edit: CampaignEdit & { name: string }) {
  const db = await addressDb();
  const [result] = await db.execute<ResultSetHeader>("INSERT IGNORE INTO kalacar_campaigns (code,name,campaign,path) VALUES (?,?,?,?)", [visitCode(edit.name), edit.name, edit.campaign ?? "", edit.path ?? "/"]);
  return result.affectedRows === 1;
}

/** Changes an ad's details. An ad seen only in visits so far gets its row here. */
export async function editCampaign(code: string, edit: CampaignEdit) {
  const db = await addressDb();
  await db.execute("INSERT IGNORE INTO kalacar_campaigns (code,name) VALUES (?,?)", [code, code === UNNAMED_META ? "" : code]);
  const columns = (["name", "campaign", "path", "spend", "hidden"] as const).filter(key => edit[key] !== undefined);
  await db.execute(`UPDATE kalacar_campaigns SET ${columns.map(key => `${key}=?`).join(",")} WHERE code=?`, [...columns.map(key => { const value = edit[key]; return typeof value === "boolean" ? Number(value) : value ?? null; }), code]);
}

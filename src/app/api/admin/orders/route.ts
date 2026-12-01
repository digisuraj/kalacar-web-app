import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/customer-auth";
import { createManualOrder, getOrderStatusCounts, listOrders, type OrderStatusFilter } from "@/lib/catalogue-db";
import { indiaToday, parseManualOrder } from "@/lib/order-sheet-rules";

const filters = new Set<OrderStatusFilter>(["all", "pending_payment", "processing", "on_hold", "dispatched", "completed", "cancelled", "refunded"]);

export async function GET(request: Request) {
  const denied = await requireOwner();
  if (denied) return denied;
  const requestedFilter = new URL(request.url).searchParams.get("status") ?? "all";
  if (!filters.has(requestedFilter as OrderStatusFilter)) return NextResponse.json({ error: "Unknown order status filter." }, { status: 400 });
  try {
    const status = requestedFilter as OrderStatusFilter;
    const [orders, statusCounts] = await Promise.all([listOrders(status), getOrderStatusCounts()]);
    return NextResponse.json({ orders, statusCounts, total: statusCounts[status], listLimit: 100 }, { headers: { "Cache-Control": "no-store" } });
  }
  catch (error) {
    console.error("Owner orders unavailable:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Orders are temporarily unavailable." }, { status: 503 });
  }
}

/** Adds an order taken on WhatsApp or the phone. It's saved as paid; the customer gets no email. */
export async function POST(request: Request) {
  const denied = await requireOwner();
  if (denied) return denied;
  const parsed = parseManualOrder(await request.json().catch(() => null), indiaToday());
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const result = await createManualOrder(parsed.value);
    return result.ok ? NextResponse.json({ id: result.id }, { status: 201 }) : NextResponse.json({ error: result.error }, { status: result.status });
  } catch (error) {
    console.error("Manual order not saved:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "The order wasn't saved. Please try again." }, { status: 503 });
  }
}

import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/customer-auth";
import { deleteOrders } from "@/lib/catalogue-db";

/** Deletes test or dummy orders for good: { ids: string[] }, up to 100 at a time. */
export async function POST(request: Request) {
  const denied = await requireOwner();
  if (denied) return denied;
  const body = await request.json().catch(() => null) as { ids?: unknown } | null;
  const ids = Array.isArray(body?.ids) ? [...new Set(body.ids.filter((id): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id)))] : [];
  if (!ids.length || ids.length > 100) return NextResponse.json({ error: "Choose 1 to 100 orders to delete." }, { status: 400 });
  try {
    return NextResponse.json({ deleted: await deleteOrders(ids) });
  } catch (error) {
    console.error("Orders not deleted:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Orders weren't deleted. Please try again." }, { status: 503 });
  }
}

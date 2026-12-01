import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/customer-auth";
import { sheetOrderSource, updateSheetRow } from "@/lib/order-sheet";
import { indiaToday, parseSheetEdit } from "@/lib/order-sheet-rules";

/** Saves the owner's cells for one order: costs, pickup date, notes, and for WhatsApp orders the price and payment. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireOwner();
  if (denied) return denied;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Order not found." }, { status: 404 });
  const body = await request.json().catch(() => null);
  try {
    const source = await sheetOrderSource(id);
    if (!source) return NextResponse.json({ error: "Only paid orders are in the sheet." }, { status: 404 });
    const parsed = parseSheetEdit(body, source === "manual", indiaToday());
    if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
    await updateSheetRow(id, parsed.value);
    return NextResponse.json({ success: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Order sheet change not saved:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "That didn't save. Please try again." }, { status: 503 });
  }
}

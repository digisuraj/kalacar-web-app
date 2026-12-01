import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/customer-auth";
import { getSheetSettings, listSheetRows, saveSheetSettings } from "@/lib/order-sheet";
import { parseSheetSettings } from "@/lib/order-sheet-rules";

const noStore = { "Cache-Control": "no-store" };

export async function GET() {
  const denied = await requireOwner();
  if (denied) return denied;
  try {
    const settings = await getSheetSettings();
    return NextResponse.json({ rows: await listSheetRows(settings), settings }, { headers: noStore });
  } catch (error) {
    console.error("Order sheet unavailable:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "The order sheet is temporarily unavailable." }, { status: 503, headers: noStore });
  }
}

/** Saves making costs per colour and the usual delivery cost. */
export async function PUT(request: Request) {
  const denied = await requireOwner();
  if (denied) return denied;
  const parsed = parseSheetSettings(await request.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    await saveSheetSettings(parsed.value);
    return NextResponse.json({ settings: parsed.value }, { headers: noStore });
  } catch (error) {
    console.error("Order sheet settings not saved:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Costs weren't saved. Please try again." }, { status: 503 });
  }
}

import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/customer-auth";
import { listLeads } from "@/lib/checkout-leads";
import { readRange } from "@/lib/checkout-step-rules";

/** Checkouts, how far people got and why they left. ?from=2026-12-01&to=2026-12-25 (days in India, both included); the last 30 days without them. */
export async function GET(request: Request) {
  const denied = await requireOwner();
  if (denied) return denied;
  const params = new URL(request.url).searchParams, range = readRange(params.get("from"), params.get("to"));
  if (!range) return NextResponse.json({ error: "Choose a start date that is not after the end date." }, { status: 400 });
  try { return NextResponse.json(await listLeads(range), { headers: { "Cache-Control": "no-store" } }); }
  catch { return NextResponse.json({ error: "Checkouts are unavailable right now." }, { status: 503 }); }
}

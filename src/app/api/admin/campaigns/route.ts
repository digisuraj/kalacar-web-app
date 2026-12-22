import { NextResponse } from "next/server";
import { addCampaign, editCampaign, listCampaigns } from "@/lib/campaigns";
import { requireOwner } from "@/lib/customer-auth";
import { siteOrigin } from "@/lib/seo";
import { parseCampaign, visitCode } from "@/lib/visit-rules";

const PERIODS = new Set([0, 1, 7, 30]);
const failed = (what: string, error: unknown) => {
  console.error(`${what}:`, error instanceof Error ? error.message : "unknown error");
  return NextResponse.json({ error: "Ad results are unavailable right now. Please try again." }, { status: 503 });
};

/** Results per ad. ?days=1, 7 or 30; 0 (or nothing) is all time. */
export async function GET(request: Request) {
  const denied = await requireOwner();
  if (denied) return denied;
  const days = Number(new URL(request.url).searchParams.get("days") ?? 0);
  if (!PERIODS.has(days)) return NextResponse.json({ error: "Choose a period from the list." }, { status: 400 });
  try { return NextResponse.json({ ...await listCampaigns(days), site: siteOrigin() }, { headers: { "Cache-Control": "no-store" } }); }
  catch (error) { return failed("Ad results unavailable", error); }
}

/** Saves a new ad: { name, campaign, path }. */
export async function POST(request: Request) {
  const denied = await requireOwner();
  if (denied) return denied;
  const parsed = parseCampaign(await request.json().catch(() => null));
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const { name } = parsed.value;
  if (!name) return NextResponse.json({ error: "Give the ad a name, like “Krishna reel 1”." }, { status: 400 });
  try {
    if (!await addCampaign({ ...parsed.value, name })) return NextResponse.json({ error: "You already have an ad with this name. Use a different name, so their results stay apart." }, { status: 409 });
    return NextResponse.json({ code: visitCode(name) }, { status: 201 });
  } catch (error) { return failed("Ad not saved", error); }
}

/** Changes an ad: { code, name?, campaign?, path?, spend?, hidden? }. The code in its link stays the same. */
export async function PATCH(request: Request) {
  const denied = await requireOwner();
  if (denied) return denied;
  const body = await request.json().catch(() => null) as { code?: unknown } | null;
  const code = visitCode(body?.code), parsed = parseCampaign(body);
  if (!code) return NextResponse.json({ error: "Ad not found." }, { status: 404 });
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try { await editCampaign(code, parsed.value); return NextResponse.json({ ok: true }); }
  catch (error) { return failed("Ad not changed", error); }
}

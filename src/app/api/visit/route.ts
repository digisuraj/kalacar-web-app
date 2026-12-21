import { NextResponse } from "next/server";
import { saveVisit } from "@/lib/campaigns";
import { MINUTE, clientIp, limitOrNull } from "@/lib/rate-limit";
import { isRobot, parseVisit } from "@/lib/visit-rules";

/** Counts a visitor who came from an ad, and each step they take: { id, code, campaign, step }. */
export async function POST(request: Request) {
  // Generous, because many phones on one mobile network can share an address.
  const limited = limitOrNull([{ key: `visit:${clientIp(request)}`, limit: 600, windowMs: 10 * MINUTE }]);
  if (limited) return limited;
  const visit = parseVisit(await request.json().catch(() => null));
  if (!visit) return NextResponse.json({ error: "Invalid visit." }, { status: 400 });
  if (isRobot(request.headers.get("user-agent"))) return NextResponse.json({ ok: true });
  try { await saveVisit(visit); return NextResponse.json({ ok: true }); }
  catch (error) {
    console.error("Visit not counted:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Not saved." }, { status: 503 });
  }
}

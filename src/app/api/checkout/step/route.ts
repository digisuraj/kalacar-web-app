import { NextResponse } from "next/server";
import { openedIn, parseSteps } from "@/lib/checkout-step-rules";
import { saveSteps } from "@/lib/checkout-steps";
import { MINUTE, clientIp, limitOrNull } from "@/lib/rate-limit";
import { isRobot } from "@/lib/visit-rules";

/** Notes how far a visit got: { id, steps: [{ step, detail, ago }] }. Nothing in the shop depends on the answer. */
export async function POST(request: Request) {
  // Generous, because many phones on one mobile network can share an address.
  const limited = limitOrNull([{ key: `checkout-step:${clientIp(request)}`, limit: 600, windowMs: 10 * MINUTE }]);
  if (limited) return limited;
  const visit = parseSteps(await request.json().catch(() => null));
  if (!visit) return NextResponse.json({ error: "Invalid steps." }, { status: 400 });
  const userAgent = request.headers.get("user-agent");
  if (isRobot(userAgent)) return NextResponse.json({ ok: true });
  const { app, device } = openedIn(userAgent);
  try { await saveSteps(visit.id, visit.steps, app, device); return NextResponse.json({ ok: true }); }
  catch (error) {
    console.error("Checkout steps not saved:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "Not saved." }, { status: 503 });
  }
}

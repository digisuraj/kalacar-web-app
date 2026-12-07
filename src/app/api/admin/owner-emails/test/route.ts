import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/customer-auth";
import { sendOwnerTestEmail } from "@/lib/owner-emails";

/** Sends a sample "not paid" order email to the owner's addresses, and says why if it can't. */
export async function POST() {
  const denied = await requireOwner();
  if (denied) return denied;
  try {
    const result = await sendOwnerTestEmail();
    return result.ok ? NextResponse.json({ sentTo: result.to }) : NextResponse.json({ error: result.error }, { status: 400 });
  } catch (error) {
    console.error("Test email failed:", error instanceof Error ? error.message : "unknown error");
    return NextResponse.json({ error: "The test email couldn't be sent. Please try again." }, { status: 503 });
  }
}

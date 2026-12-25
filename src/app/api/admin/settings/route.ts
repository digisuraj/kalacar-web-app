import { NextResponse } from "next/server";
import { requireOwner } from "@/lib/customer-auth";
import { getGiftWrap, parseGiftWrap, saveGiftWrap } from "@/lib/settings";
import { getFestive, parseFestive, saveFestive } from "@/lib/festive";
import { getInstagram, parseInstagram, saveInstagram } from "@/lib/instagram";
import { getBrand, parseBrand, saveBrand } from "@/lib/brand";
import { getTracking, parseTracking, saveTracking } from "@/lib/tracking";
import { getShopLink, parseShopLink, saveShopLink } from "@/lib/shop-link";
import { getStoreSettings, parseStoreSettings, saveStoreSettings } from "@/lib/store-status";
import { signalled } from "@/lib/realtime";
import { getFooter, parseFooter, saveFooter } from "@/lib/site-content";
import { getSeo, parseSeo, saveSeo } from "@/lib/seo";
import { getOwnerEmails, parseOwnerEmails, saveOwnerEmails } from "@/lib/owner-emails";
import { SEO_TAG } from "@/lib/seo-cache";
import { revalidateTag } from "next/cache";

export async function GET() {
  const denied = await requireOwner();
  if (denied) return denied;
  try { return NextResponse.json({ giftWrap: await getGiftWrap(), store: await getStoreSettings(), shopLink: await getShopLink(), instagram: await getInstagram(), festive: await getFestive(), brand: await getBrand(), tracking: await getTracking(), footer: await getFooter(), seo: await getSeo(), ownerEmails: await getOwnerEmails() }, { headers: { "Cache-Control": "no-store" } }); }
  catch { return NextResponse.json({ error: "Settings are unavailable right now." }, { status: 503 }); }
}

async function handlePATCH(request: Request) {
  const denied = await requireOwner();
  if (denied) return denied;
  const body = await request.json().catch(() => null) as { giftWrap?: unknown; store?: unknown; shopLink?: unknown; instagram?: unknown; festive?: unknown; brand?: unknown; tracking?: unknown; footer?: unknown; seo?: unknown; ownerEmails?: unknown } | null;
  if (body?.shopLink !== undefined) {
    const link = parseShopLink(body.shopLink);
    if ("error" in link) return NextResponse.json({ error: link.error }, { status: 400 });
    try { await saveShopLink(link.value); return NextResponse.json({ shopLink: await getShopLink() }); }
    catch { return NextResponse.json({ error: "Could not save settings." }, { status: 503 }); }
  }
  if (body?.ownerEmails !== undefined) {
    const parsed = parseOwnerEmails(body.ownerEmails);
    if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
    try { await saveOwnerEmails(parsed.value); return NextResponse.json({ ownerEmails: parsed.value }); }
    catch { return NextResponse.json({ error: "Could not save settings." }, { status: 503 }); }
  }
  if (body?.seo !== undefined) {
    const seo = parseSeo(body.seo);
    try { await saveSeo(seo); revalidateTag(SEO_TAG, { expire: 0 }); return NextResponse.json({ seo }); }
    catch { return NextResponse.json({ error: "Could not save settings." }, { status: 503 }); }
  }
  if (body?.footer !== undefined) {
    const footer = parseFooter(body.footer);
    try { await saveFooter(footer); return NextResponse.json({ footer }); }
    catch { return NextResponse.json({ error: "Could not save settings." }, { status: 503 }); }
  }
  if (body?.tracking !== undefined) {
    // A dashboard page opened before Clarity was added doesn't send it, so what is saved is kept.
    const saved = await getTracking().catch(() => null);
    if (!saved) return NextResponse.json({ error: "Could not save settings." }, { status: 503 });
    const tracking = parseTracking({ clarityId: saved.clarityId, clarityOn: saved.clarityOn, ...(body.tracking as object | null) });
    if ("error" in tracking) return NextResponse.json({ error: tracking.error }, { status: 400 });
    try { await saveTracking(tracking.value); return NextResponse.json({ tracking: tracking.value }); }
    catch { return NextResponse.json({ error: "Could not save settings." }, { status: 503 }); }
  }
  if (body?.brand !== undefined) {
    const brand = parseBrand(body.brand);
    try { await saveBrand(brand); return NextResponse.json({ brand }); }
    catch { return NextResponse.json({ error: "Could not save settings." }, { status: 503 }); }
  }
  if (body?.festive !== undefined) {
    const festive = parseFestive(body.festive);
    if (!festive) return NextResponse.json({ error: "Choose a decoration from the list." }, { status: 400 });
    try { await saveFestive(festive); return NextResponse.json({ festive }); }
    catch { return NextResponse.json({ error: "Could not save settings." }, { status: 503 }); }
  }
  if (body?.instagram !== undefined) {
    const instagram = parseInstagram(body.instagram);
    if ("error" in instagram) return NextResponse.json({ error: instagram.error }, { status: 400 });
    try { await saveInstagram(instagram.value); return NextResponse.json({ instagram: instagram.value }); }
    catch { return NextResponse.json({ error: "Could not save settings." }, { status: 503 }); }
  }
  if (body?.store !== undefined) {
    const store = parseStoreSettings(body.store);
    if ("error" in store) return NextResponse.json({ error: store.error }, { status: 400 });
    try { await saveStoreSettings(store.value); return NextResponse.json({ store: store.value }); }
    catch { return NextResponse.json({ error: "Could not save settings." }, { status: 503 }); }
  }
  const parsed = parseGiftWrap(body?.giftWrap);
  if ("error" in parsed) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try { await saveGiftWrap(parsed.value); return NextResponse.json({ giftWrap: parsed.value }); }
  catch { return NextResponse.json({ error: "Could not save settings." }, { status: 503 }); }
}

export const PATCH = signalled(["store", "settings"], handlePATCH);

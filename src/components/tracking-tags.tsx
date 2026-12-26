"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { useSiteContent } from "@/components/site-content-provider";
import { noteJourney } from "@/lib/journey";
import { noteArrival, noteStep } from "@/lib/visit-source";
import type { VisitStep } from "@/lib/visit-rules";

// Loads the Meta Pixel, Google tags and Microsoft Clarity saved in dashboard Settings, once, on every shop page.
type MetaPixel = ((...args: unknown[]) => void) & { callMethod?: (...args: unknown[]) => void; queue: unknown[]; push: MetaPixel; loaded: boolean; version: string };
type Clarity = ((...args: unknown[]) => void) & { q?: unknown[] };
declare global { interface Window { fbq?: MetaPixel; _fbq?: MetaPixel; dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void; clarity?: Clarity } }

export type TrackedItem = { id: string; name: string; variant?: string; price: number; quantity: number };
type ShopEvent = "view_item" | "add_to_cart" | "view_checkout" | "begin_checkout" | "add_payment_info" | "purchase";
// view_checkout (opened the checkout page) has no Meta standard event, so it is sent as a custom one.
const META_NAMES: Record<ShopEvent, string> = { view_item: "ViewContent", add_to_cart: "AddToCart", view_checkout: "ViewCheckout", begin_checkout: "InitiateCheckout", add_payment_info: "AddPaymentInfo", purchase: "Purchase" };
const META_CUSTOM = new Set<ShopEvent>(["view_checkout"]);

// The steps shown per ad in the dashboard. Paid orders are counted from the orders themselves.
const VISIT_STEP: Partial<Record<ShopEvent, VisitStep>> = { view_item: "product", add_to_cart: "bag", view_checkout: "checkout" };

// Events wait here until the saved tags start; if none are saved they are dropped.
let tags: { meta: boolean; gtm: boolean; gtag: boolean } | null = null;
type Extra = { orderId?: string; value?: number };
let waiting: [ShopEvent, TrackedItem[], Extra][] = [];

function send(event: ShopEvent, items: TrackedItem[], { orderId, value = items.reduce((sum, item) => sum + item.price * item.quantity, 0) }: Extra) {
  if (!tags) return;
  if (tags.meta) window.fbq?.(META_CUSTOM.has(event) ? "trackCustom" : "track", META_NAMES[event], { content_ids: items.map(item => item.id), content_type: "product", contents: items.map(item => ({ id: item.id, quantity: item.quantity })), num_items: items.reduce((sum, item) => sum + item.quantity, 0), value, currency: "INR" }, orderId ? { eventID: `${event}-${orderId}` } : undefined);
  const ecommerce = { currency: "INR", value, ...(orderId ? { transaction_id: orderId } : {}), items: items.map(item => ({ item_id: item.id, item_name: item.name, item_variant: item.variant ?? "", price: item.price, quantity: item.quantity })) };
  // Tag Manager reads plain dataLayer events; gtag.js IDs get the same event through gtag().
  if (tags.gtm) { window.dataLayer?.push({ ecommerce: null }); window.dataLayer?.push({ event, ecommerce }); }
  if (tags.gtag) window.gtag?.("event", event, ecommerce);
}

/** Tells Meta and Google about a shopping step. Safe to call before the tags load or when none are set up.
 *  Purchases pass the order ID (so Meta can drop repeats) and the amount actually paid. */
export function trackShopEvent(event: ShopEvent, items: TrackedItem[], extra: Extra = {}) {
  if (!items.length) return;
  const step = VISIT_STEP[event];
  if (step) { noteStep(step); if (step !== "visit") noteJourney(step); }
  if (tags) send(event, items, extra); else waiting.push([event, items, extra]);
}

/** A one-off event with no products, such as an answer to the leaving survey. Dropped if no tags are set up. */
export function trackOtherEvent(event: string, params: Record<string, string | number>) {
  if (!tags) return;
  if (tags.meta) window.fbq?.("trackCustom", event.replace(/(^|_)(\w)/g, (_, __, letter: string) => letter.toUpperCase()), params);
  if (tags.gtm) window.dataLayer?.push({ event, ...params });
  if (tags.gtag) window.gtag?.("event", event, params);
}

function startEvents(next: { meta: boolean; gtm: boolean; gtag: boolean }) {
  tags = next.meta || next.gtm || next.gtag ? next : null;
  const queued = waiting; waiting = [];
  for (const [event, items, extra] of queued) send(event, items, extra);
}

function addScript(src: string) {
  if (document.querySelector(`script[src="${src}"]`)) return;
  const script = document.createElement("script");
  script.async = true; script.src = src;
  document.head.appendChild(script);
}

/** Meta's own base code: calls wait in a queue until fbevents.js arrives. */
function startMetaPixel(id: string) {
  if (window.fbq) return;
  const fbq = function (...args: unknown[]) { if (fbq.callMethod) fbq.callMethod(...args); else fbq.queue.push(args); } as MetaPixel;
  fbq.push = fbq; fbq.loaded = true; fbq.version = "2.0"; fbq.queue = [];
  window.fbq = fbq; window._fbq ??= fbq;
  addScript("https://connect.facebook.net/en_US/fbevents.js");
  fbq("init", id);
  fbq("track", "PageView");
}

/** GTM-… IDs load as a tag container (as Google's install code does); G-/AW-/… IDs load gtag.js and are configured. */
function startGoogleTags(ids: string[]) {
  window.dataLayer = window.dataLayer || [];
  // gtag must push the arguments object itself, as Google's code does.
  // eslint-disable-next-line prefer-rest-params
  window.gtag ??= function () { window.dataLayer!.push(arguments); };
  window.gtag("js", new Date());
  const direct = ids.filter(id => !id.startsWith("GTM-"));
  for (const id of ids.filter(id => id.startsWith("GTM-"))) addScript(`https://www.googletagmanager.com/gtm.js?id=${id}`);
  if (direct.length) addScript(`https://www.googletagmanager.com/gtag/js?id=${direct[0]}`);
  for (const id of direct) window.gtag("config", id);
}

/** Microsoft Clarity records visits (taps, scrolling, pages) for the owner to watch. Calls wait in a queue until it arrives.
 *  It never records what is typed in a box; places that show a customer's details carry data-clarity-mask="true". */
function startClarity(id: string) {
  if (window.clarity) return;
  const clarity: Clarity = (...args: unknown[]) => { (clarity.q ??= []).push(args); };
  window.clarity = clarity;
  // Recordings start once the page has finished loading, so they never slow the first photo and price.
  const load = () => addScript(`https://www.clarity.ms/tag/${id}`);
  if (document.readyState === "complete") load(); else window.addEventListener("load", load, { once: true });
}

export function TrackingTags() {
  const { tracking, ready } = useSiteContent();
  const pathname = usePathname();
  const started = useRef(false);
  const lastPath = useRef(pathname);
  // Which ad the shopper came from is noted even when no Meta or Google tags are saved.
  useEffect(() => {
    try { noteArrival(); } catch { /* counting must never break the shop */ }
    const onClick = (event: MouseEvent) => { if (event.target instanceof Element && event.target.closest('a[href^="https://wa.me/"]')) { noteStep("whatsapp"); noteJourney("whatsapp"); } };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  const metaId = tracking?.metaPixelId ?? "", googleIds = (tracking?.googleTagIds ?? []).join(","), clarityId = tracking?.clarityOn ? tracking.clarityId : "";
  useEffect(() => {
    if (!ready || started.current) return;
    started.current = true; lastPath.current = pathname;
    const ids = googleIds ? googleIds.split(",") : [];
    if (metaId) startMetaPixel(metaId);
    if (ids.length) startGoogleTags(ids);
    if (clarityId) startClarity(clarityId);
    startEvents({ meta: Boolean(metaId), gtm: ids.some(id => id.startsWith("GTM-")), gtag: ids.some(id => !id.startsWith("GTM-")) });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- start once, when the settings first arrive
  }, [ready, metaId, googleIds, clarityId]);
  // Moving between pages doesn't reload the site, so Meta is told about each new page. Google tags see it themselves.
  useEffect(() => {
    if (!started.current || lastPath.current === pathname) return;
    lastPath.current = pathname;
    window.fbq?.("track", "PageView");
  }, [pathname]);
  return null;
}

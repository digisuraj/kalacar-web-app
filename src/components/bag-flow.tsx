"use client";

import { lineTotal } from "@/lib/pair-offer";
import { SUPPORT_WHATSAPP, whatsappLink } from "@/data/support";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { CouponBox, type AppliedCoupon } from "@/components/coupon-box";
import { BagLines, GiftChoice, money, SubtotalRows, TotalsPhotos } from "@/components/bag-lines";
import { useCart } from "@/components/cart-provider";
import { useSiteContent } from "@/components/site-content-provider";
import type { RazorpayPaymentSuccess } from "@/types/razorpay";
import { AddressFields, addressSummary, emptyAddress, toDraft } from "@/components/address-fields";
import type { AddressDraft, SavedAddress } from "@/components/address-fields";
import { updatesGoTo } from "@/lib/store-info";
import { trackShopEvent } from "@/components/tracking-tags";
import { DeliveryLine } from "@/components/product-facts";
import { LeaveSurvey } from "@/components/leave-survey";
import { FreeRows, PayLabel, SecuredBy, SecureCheckoutTitle, TaxNote, TrustLine, YouSave } from "@/components/trust";
import { ArrowRight, BagIcon, External } from "@/components/icons";
import { orderVisit } from "@/lib/visit-source";
import { endJourney, journeyId, noteJourney } from "@/lib/journey";


type SavedCheckout = { fingerprint: string; idempotencyKey: string; orderId: string; razorpayOrderId: string; amount: number };
const SAVED_CHECKOUT_KEY = "kalacar.pending-checkout.v1";
// A new address being typed at checkout, kept for this tab only so a refresh or back/forward doesn't lose it.
const ADDRESS_DRAFT_KEY = "kalacar.checkout-draft.v1";
type AddressDraftStore = { customer: AddressDraft; saveAddress: boolean };

function readAddressDraft(): AddressDraftStore | null {
  try {
    const raw = sessionStorage.getItem(ADDRESS_DRAFT_KEY);
    const draft = raw ? JSON.parse(raw) as AddressDraftStore : null;
    return draft && typeof draft.customer === "object" && typeof draft.customer.address === "string" ? draft : null;
  } catch { return null; }
}
const clearAddressDraft = () => { try { sessionStorage.removeItem(ADDRESS_DRAFT_KEY); } catch { /* storage unavailable */ } };
function readSavedCheckout(): SavedCheckout | null {
  try {
    const value = localStorage.getItem(SAVED_CHECKOUT_KEY);
    if (!value) return null;
    const saved = JSON.parse(value) as Partial<SavedCheckout>;
    if (typeof saved.fingerprint !== "string" || typeof saved.idempotencyKey !== "string" || !/^[0-9a-f-]{36}$/i.test(saved.idempotencyKey)) return null;
    if (typeof saved.orderId !== "string" || typeof saved.razorpayOrderId !== "string" || typeof saved.amount !== "number") return null;
    return saved as SavedCheckout;
  } catch { return null; }
}

/** Why Razorpay says a payment failed, for the owner. */
const noteFailed = (error?: { description?: string; reason?: string }) => noteJourney("failed", error?.description || error?.reason?.replaceAll("_", " ") || "Payment failed");

/** Does the bag still hold the same items as the saved order? If not, paying the old order mustn't empty it. */
function sameBag(fingerprint: string, lines: Array<{ id: string; variantId?: string }>) {
  try {
    const key = (items: Array<{ id: string; variantId?: string }>) => JSON.stringify([...items].sort((a, b) => `${a.id}:${a.variantId ?? ""}`.localeCompare(`${b.id}:${b.variantId ?? ""}`)));
    return key((JSON.parse(fingerprint) as { items: Array<{ id: string; variantId?: string }> }).items) === key(lines);
  } catch { return false; }
}

function loadRazorpay() {
  if (window.Razorpay) return Promise.resolve(true);
  return new Promise<boolean>((resolve) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
}

/** The bag ("cart" step) and checkout ("checkout" step) pages: items on the left, summary or checkout on the right.
 *  Each step has its own URL, and a paid order opens /order-confirmed, so ad platforms can follow the funnel by page.
 *  All prices and stock are decided again by the server at payment. */
export default function BagFlow({ step }: { step: "cart" | "checkout" }) {
  const { testPayments, productPage } = useSiteContent();
  const { lines, resolved, subtotal, count, clear, catalogueLoading, catalogueError, giftOffer, wantGift, setWantGift } = useCart();
  const router = useRouter();
  const [notice, setNotice] = useState("");
  const [openingOrder, setOpeningOrder] = useState(false);
  const giftTotal = giftOffer && wantGift ? giftOffer.price * count : 0;
  const [coupon, setCoupon] = useState<AppliedCoupon | null>(null);
  const [couponNote, setCouponNote] = useState("");
  const discount = coupon?.discount ?? 0;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [verificationData, setVerificationData] = useState<{ orderId: string; payment: RazorpayPaymentSuccess } | null>(null);
  const checkoutKey = useRef({ fingerprint: "", value: "" });
  const [customer, setCustomer] = useState<AddressDraft>(emptyAddress());
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  const [selectedAddress, setSelectedAddress] = useState("new");
  const [saveAddress, setSaveAddress] = useState(true);
  const [draftRestored, setDraftRestored] = useState(false);
  const draftReady = useRef(false); // don't overwrite a stored draft before it has been restored
  const [accountLoaded, setAccountLoaded] = useState(false);
  const [account, setAccount] = useState<{ name: string; email: string; phone: string } | null>(null);
  // A guest's email for the order confirmation. Signed-in buyers use their account's email.
  const [guestEmail, setGuestEmail] = useState("");
  const orderEmail = account?.email ?? guestEmail.trim();
  const [savedCheckout, setSavedCheckout] = useState<SavedCheckout | null>(null);
  const [paymentStatus, setPaymentStatus] = useState("");
  const lastAutoSyncAt = useRef(0);
  const products = resolved.map(({ key, product, colour, line }) => ({ key, item: product, colour, quantity: line.quantity }));
  const [leadId, setLeadId] = useState("");
  const lastLead = useRef("");

  // One id per checkout visit, so typing more details updates the same saved checkout.
  useEffect(() => {
    if (step !== "checkout") return;
    setLeadId(journeyId());
  }, [step]);

  // Once a name and mobile number are typed, the checkout is saved for the owner to follow up if it isn't paid.
  useEffect(() => {
    if (step !== "checkout" || !leadId || !resolved.length) return;
    const phone = customer.phone.replace(/\D/g, "").replace(/^(?:91|0)(?=\d{10}$)/, "");
    if (customer.fullName.trim().length < 2 || !/^[6-9]\d{9}$/.test(phone)) return;
    const body = JSON.stringify({ id: leadId, name: customer.fullName.trim(), phone, email: orderEmail, pincode: customer.pincode, items: resolved.map(({ product, colour, line }) => ({ id: product.id, variantId: colour.id, quantity: line.quantity })) });
    if (body === lastLead.current) return;
    const timer = setTimeout(() => {
      lastLead.current = body;
      void fetch("/api/checkout/lead", { method: "POST", headers: { "Content-Type": "application/json" }, body }).catch(() => { lastLead.current = ""; });
    }, 1200);
    return () => clearTimeout(timer);
  }, [step, leadId, customer.fullName, customer.phone, customer.pincode, orderEmail, resolved]);

  // Which boxes are filled in (not what is in them), so the owner can see where people stop.
  useEffect(() => {
    if (step !== "checkout" || !resolved.length) return;
    if (customer.fullName.trim().length >= 2) noteJourney("name");
    if (customer.phone.replace(/\D/g, "").length >= 10) noteJourney("phone");
    if (/^[1-9]\d{5}$/.test(customer.pincode)) noteJourney("pin");
    if (customer.address.trim().length >= 8) noteJourney("address");
    if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(orderEmail)) noteJourney("email");
  }, [step, resolved.length, customer.fullName, customer.phone, customer.pincode, customer.address, orderEmail]);
  // Pay pressed with a box still empty or wrong: the browser marks each one; the first is noted by its label.
  const lastMissing = useRef(0);
  const onMissing = (event: FormEvent<HTMLFormElement>) => {
    if (Date.now() - lastMissing.current < 300) return;
    lastMissing.current = Date.now();
    if (event.target instanceof Element) noteJourney("missing", event.target.closest("label")?.firstChild?.textContent ?? "");
  };

  // Opening the checkout page, before Pay: lets ads and analytics see where shoppers drop off.
  const checkoutViewed = useRef(false);
  useEffect(() => {
    if (step !== "checkout" || checkoutViewed.current || !resolved.length) return;
    checkoutViewed.current = true;
    trackShopEvent("view_checkout", resolved.map(({ product, colour, line }) => ({ id: product.id, name: product.name, variant: colour.name, price: colour.price, quantity: line.quantity })), { value: resolved.reduce((sum, { product, colour, line }) => sum + lineTotal(colour.price, line.quantity, product.pairOffer), 0) });
  }, [step, resolved]);

  useEffect(() => {
    if (!draftReady.current) return;
    const typed = [customer.address, customer.city, customer.state, customer.pincode, customer.landmark, customer.instructions].some(part => part.trim());
    try {
      if (selectedAddress === "new" && typed) sessionStorage.setItem(ADDRESS_DRAFT_KEY, JSON.stringify({ customer, saveAddress }));
      else sessionStorage.removeItem(ADDRESS_DRAFT_KEY);
    } catch { /* storage unavailable: nothing to keep */ }
  }, [customer, selectedAddress, saveAddress]);

  // Addresses load once per account, so typed details and the chosen address stay.
  const addressesFor = useRef("");
  useEffect(() => {
    void fetch("/api/auth/session", { cache: "no-store" }).then(response => response.json()).then((data: { user: { name: string; email: string; phone: string } | null }) => {
      setAccount(data.user);
      if (data.user && addressesFor.current !== data.user.email) {
        const user = data.user;
        addressesFor.current = user.email;
        setCustomer(previous => ({ ...previous, fullName: previous.fullName || user.name, phone: previous.phone || user.phone }));
        void fetch("/api/account/addresses", { cache: "no-store" }).then(r => r.ok ? r.json() : { addresses: [] }).then((book: { addresses?: SavedAddress[] }) => {
          const list = book.addresses ?? [];
          setSavedAddresses(list);
          const preferred = list.find(a => a.isDefault) ?? list[0];
          const stored = readAddressDraft();
          if (stored) { setSelectedAddress("new"); setCustomer(stored.customer); setSaveAddress(stored.saveAddress); setDraftRestored(true); }
          else if (preferred) { setSelectedAddress(preferred.id); setCustomer(toDraft(preferred)); setSaveAddress(false); }
          draftReady.current = true;
        }).catch(() => undefined);
      }
      if (!data.user) addressesFor.current = "";
      const saved = readSavedCheckout();
      setSavedCheckout(saved);
      if (saved?.orderId) void syncSavedCheckout(saved, true);
    }).catch(() => undefined).finally(() => setAccountLoaded(true));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!savedCheckout?.orderId) return;
    const onReturnToPage = () => {
      if (document.visibilityState !== "visible" || Date.now() - lastAutoSyncAt.current < 5000) return;
      lastAutoSyncAt.current = Date.now();
      void syncSavedCheckout(savedCheckout, true);
    };
    window.addEventListener("focus", onReturnToPage);
    document.addEventListener("visibilitychange", onReturnToPage);
    return () => { window.removeEventListener("focus", onReturnToPage); document.removeEventListener("visibilitychange", onReturnToPage); };
  }, [savedCheckout?.orderId]);

  /** With the bag emptied, the order-confirmed page opens. If the bag still holds other items, a notice shows instead. */
  function confirmPaid(message: string, bagCleared: boolean, orderId: string) {
    noteJourney("paid"); endJourney();
    if (!bagCleared) { setNotice(message); return; }
    setOpeningOrder(true);
    router.replace(`/order-confirmed?order=${encodeURIComponent(orderId)}`);
  }

  /** Drops the saved checkout, so the next Pay places a fresh order. */
  function forgetSavedCheckout() {
    localStorage.removeItem(SAVED_CHECKOUT_KEY); setSavedCheckout(null); setPaymentStatus(""); checkoutKey.current = { fingerprint: "", value: "" };
  }
  const CANCELLED = ["cancelled", "payment_cancelled", "payment_setup_failed"];
  // The server can't find the saved order for this visitor (placed while signed in to another account, or in another session).
  // Nothing more can be done with it here, so it is let go and the bag can be paid for afresh. Unpaid orders expire on the server by themselves.
  const unreachableNotice = (orderId: string) => `We couldn't open your earlier unpaid order ${orderId.slice(0, 8).toUpperCase()} here, so it was cleared. You can pay for your bag now. If you already paid for it, you'll find it in your account.`;
  const cancelledNotice = (orderId: string) => `Order ${orderId.slice(0, 8).toUpperCase()} was cancelled and nothing was charged. Your bag is still here.`;

  /** Cancels the saved unpaid order (the server asks Razorpay first). Returns false if it turned out to be paid or is still being paid. */
  async function cancelSavedOrder(saved: SavedCheckout): Promise<false | "cancelled" | "gone"> {
    const response = await fetch(`/api/account/orders/${saved.orderId}/cancel`, { method: "POST", cache: "no-store" });
    if (response.status === 404) { forgetSavedCheckout(); return "gone"; }
    const result = await response.json().catch(() => ({})) as { status?: string; error?: string };
    if (!response.ok) throw new Error(result.error || "Could not cancel the earlier order. Please try again.");
    if (result.status === "paid") { await syncSavedCheckout(saved, true, sameBag(saved.fingerprint, lines)); return false; }
    forgetSavedCheckout();
    return "cancelled";
  }

  async function cancelUnpaid() {
    if (!savedCheckout?.orderId || !window.confirm(`Cancel unpaid order ${savedCheckout.orderId.slice(0, 8).toUpperCase()}? Your bag stays as it is.`)) return;
    const saved = savedCheckout;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await cancelSavedOrder(saved);
      if (result) setNotice(result === "gone" ? unreachableNotice(saved.orderId) : cancelledNotice(saved.orderId));
    }
    catch (e) { setError(e instanceof Error ? e.message : "Could not cancel the order."); }
    finally { setBusy(false); }
  }

  async function syncSavedCheckout(saved = savedCheckout, quiet = false, clearCurrentCart = true) {
    if (!saved?.orderId) return;
    if (quiet) lastAutoSyncAt.current = Date.now();
    if (!quiet) { setBusy(true); setError(""); }
    try {
      const response = await fetch(`/api/account/orders/${saved.orderId}/sync`, { method: "POST", cache: "no-store" });
      if (response.status === 404) { forgetSavedCheckout(); setError(""); if (!quiet) setNotice(unreachableNotice(saved.orderId)); return; }
      const result = await response.json() as { status?: string; error?: string };
      if (!response.ok) throw new Error(result.error || "Could not check payment status.");
      if (CANCELLED.includes(result.status ?? "")) { forgetSavedCheckout(); setError(""); setNotice(cancelledNotice(saved.orderId)); return; }
      setPaymentStatus(result.status || "payment_pending");
      if (result.status === "paid") {
        localStorage.removeItem(SAVED_CHECKOUT_KEY); setSavedCheckout(null); clearAddressDraft(); if (clearCurrentCart) { clear(); setWantGift(false); }
        setError(""); confirmPaid(`Payment confirmed. Order ${saved.orderId.slice(0, 8)} is recorded.`, clearCurrentCart, saved.orderId);
      } else if (!quiet) {
        setError(`The order is still saved as ${result.status?.replaceAll("_", " ")}. Check your account or retry this same order.`);
      } else {
        setError("Payment is not confirmed yet. Your order is saved; check its status before trying again.");
      }
    } catch (e) {
      if (!quiet) setError(e instanceof Error ? e.message : "Could not check payment status. Your saved order is still available in your account.");
    } finally { if (!quiet) setBusy(false); }
  }

  /** Pays the saved order again. The server asks Razorpay first, so a paid order is never charged twice. */
  async function retrySavedCheckout() {
    if (!savedCheckout?.orderId) return;
    const saved = savedCheckout;
    noteJourney("retry");
    setBusy(true); setError("");
    const sameItems = sameBag(saved.fingerprint, lines);
    try {
      const response = await fetch(`/api/account/orders/${saved.orderId}/retry`, { method: "POST" });
      if (response.status === 404) { forgetSavedCheckout(); setNotice(unreachableNotice(saved.orderId)); return; }
      const retry = await response.json() as { status?: string; error?: string; orderId: string; razorpayOrderId: string; amount: number; currency: string; keyId: string; customer: { name: string; email: string; phone: string } };
      if (!response.ok) throw new Error(retry.error || "Could not reopen payment.");
      if (retry.status === "cancelled") { forgetSavedCheckout(); setNotice(`${cancelledNotice(saved.orderId)} Tap Pay to place it again.`); return; }
      if (retry.status === "paid") {
        localStorage.removeItem(SAVED_CHECKOUT_KEY); setSavedCheckout(null); clearAddressDraft(); if (sameItems) { clear(); setWantGift(false); }
        setPaymentStatus("paid"); confirmPaid(`This order is already paid. Order ${saved.orderId.slice(0, 8)} is recorded.`, sameItems, saved.orderId);
        return;
      }
      if (!await loadRazorpay() || !window.Razorpay) throw new Error("Razorpay Checkout could not load. Please check your connection and retry.");
      const digits = retry.customer.phone.replace(/\D/g, "");
      const checkout = new window.Razorpay({
        key: retry.keyId, amount: retry.amount, currency: retry.currency, name: "Kalacar",
        description: "Small devotional murti order", order_id: retry.razorpayOrderId,
        prefill: { name: retry.customer.name, email: retry.customer.email, contact: digits.length === 10 ? `+91${digits}` : retry.customer.phone },
        handler: (payment) => void verifyPayment(retry.orderId, payment, sameItems),
        modal: {
          backdropclose: false, escape: false, handleback: false, confirm_close: true,
          ondismiss: () => { noteJourney("closed"); setError("Payment window closed. Your order is kept for 1 hour: use Retry payment to pay, or Cancel order."); void syncSavedCheckout(saved, true, sameItems); },
        },
      });
      checkout.on("payment.failed", result => { noteFailed(result.error); setPaymentStatus("payment_failed"); setError(result.error?.description || "Payment failed. You can retry this order."); });
      checkout.open(); noteJourney("window");
    } catch (retryError) { noteJourney("error", retryError instanceof Error ? retryError.message : "Could not reopen payment."); setError(retryError instanceof Error ? retryError.message : "Could not reopen payment."); }
    finally { setBusy(false); }
  }

  async function verifyPayment(orderId: string, payment: RazorpayPaymentSuccess, clearBag = true) {
    setBusy(true); setError("");
    try {
      const result = await fetch("/api/checkout/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId, ...payment }) });
      const verification = await result.json() as { error?: string; status?: string };
      if (!result.ok || verification.status !== "paid") throw new Error(verification.error || "Payment is still being verified.");
      const confirmation = `Payment confirmed${testPayments ? " in test mode" : ""}. Order ${orderId.slice(0, 8).toUpperCase()} is recorded.`;
      localStorage.removeItem(SAVED_CHECKOUT_KEY); setSavedCheckout(null); clearAddressDraft();
      setVerificationData(null); if (clearBag) { clear(); setWantGift(false); } checkoutKey.current = { fingerprint: "", value: "" };
      confirmPaid(confirmation, clearBag, orderId);
    } catch (verificationError) {
      setVerificationData({ orderId, payment });
      setError(verificationError instanceof Error ? verificationError.message : "Payment verification is pending. Keep this page open and retry.");
    } finally { setBusy(false); }
  }

  async function startCheckout(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice(""); noteJourney("pay");
    trackShopEvent("begin_checkout", resolved.map(({ product, colour, line }) => ({ id: product.id, name: product.name, variant: colour.name, price: colour.price, quantity: line.quantity })), { value: subtotal });
    try { await placeOrder(); }
    catch (checkoutError) { noteJourney("error", checkoutError instanceof Error ? checkoutError.message : "Could not start checkout."); setError(checkoutError instanceof Error ? checkoutError.message : "Could not start checkout."); }
    finally { setBusy(false); }
  }

  async function placeOrder(startedAfresh = false): Promise<void> {
    if (!await loadRazorpay() || !window.Razorpay) throw new Error("Razorpay Checkout could not load. Please check your connection and retry.");
    const fingerprint = JSON.stringify({ items: [...lines].sort((a, b) => `${a.id}:${a.variantId ?? ""}`.localeCompare(`${b.id}:${b.variantId ?? ""}`)), customer, email: orderEmail.toLowerCase(), gift: Boolean(giftOffer && wantGift), coupon: coupon?.code ?? "" });
    let existing = readSavedCheckout();
    // The bag or address changed since an earlier unpaid order: that order is cancelled (after checking Razorpay) so its stock is freed.
    if (existing && existing.fingerprint !== fingerprint) {
      if (existing.orderId && !await cancelSavedOrder(existing)) return;
      forgetSavedCheckout(); existing = null;
    }
    if (!checkoutKey.current.value || checkoutKey.current.fingerprint !== fingerprint) {
      checkoutKey.current = { fingerprint, value: existing?.fingerprint === fingerprint ? existing.idempotencyKey : crypto.randomUUID() };
    }
    const persisted: SavedCheckout = { fingerprint, idempotencyKey: checkoutKey.current.value, orderId: existing?.fingerprint === fingerprint ? existing.orderId : "", razorpayOrderId: existing?.fingerprint === fingerprint ? existing.razorpayOrderId : "", amount: existing?.fingerprint === fingerprint ? existing.amount : 0 };
    localStorage.setItem(SAVED_CHECKOUT_KEY, JSON.stringify(persisted));
    const response = await fetch("/api/checkout/orders", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idempotencyKey: checkoutKey.current.value, items: resolved.map(({ product, colour, line }) => ({ id: product.id, variantId: colour.id, quantity: line.quantity })), customer, email: account ? undefined : orderEmail, saveAddress: Boolean(account) && selectedAddress === "new" && saveAddress, giftWrap: Boolean(giftOffer && wantGift), couponCode: coupon?.code ?? null, visit: orderVisit() }) });
    const order = await response.json() as { coupon?: boolean; stale?: "paid" | "cancelled"; error?: string; orderId: string; razorpayOrderId: string; amount: number; currency: string; keyId: string };
    if (!response.ok && order.stale && !startedAfresh) {
      if (order.stale === "paid") { await syncSavedCheckout({ ...persisted, orderId: order.orderId }, true); return; }
      forgetSavedCheckout(); return placeOrder(true);
    }
    if (!response.ok) {
      if (response.status === 502) { checkoutKey.current = { fingerprint: "", value: "" }; localStorage.removeItem(SAVED_CHECKOUT_KEY); setSavedCheckout(null); }
      // The coupon stopped applying (expired, used up…): nothing was charged; drop it so the total is honest.
      if (order.coupon) { checkoutKey.current = { fingerprint: "", value: "" }; localStorage.removeItem(SAVED_CHECKOUT_KEY); setSavedCheckout(null); setCoupon(null); throw new Error(`${order.error} The coupon was removed — check the new total and try again.`); }
      throw new Error(order.error || "Could not start checkout.");
    }
    const activeOrder: SavedCheckout = { ...persisted, orderId: order.orderId, razorpayOrderId: order.razorpayOrderId, amount: order.amount };
    localStorage.setItem(SAVED_CHECKOUT_KEY, JSON.stringify(activeOrder)); setSavedCheckout(activeOrder);
    const checkout = new window.Razorpay({
      key: order.keyId, amount: order.amount, currency: order.currency, name: "Kalacar",
      description: "Small devotional murti order", order_id: order.razorpayOrderId,
      prefill: { name: customer.fullName, email: orderEmail, contact: customer.phone.replace(/\D/g, "").length === 10 ? `+91${customer.phone.replace(/\D/g, "")}` : customer.phone },
      handler: (payment) => void verifyPayment(order.orderId, payment),
      modal: {
        backdropclose: false, escape: false, handleback: false, confirm_close: true,
        ondismiss: () => { noteJourney("closed"); setError("Payment window closed. Your order is kept for 1 hour: use Retry payment to pay, or Cancel order."); void syncSavedCheckout(activeOrder, true); },
      },
    });
    checkout.on("payment.failed", result => { noteFailed(result.error); setError(result.error?.description || "Payment failed. You can try again."); });
    checkout.open(); noteJourney("window");
    trackShopEvent("add_payment_info", resolved.map(({ product, colour, line }) => ({ id: product.id, name: product.name, variant: colour.name, price: colour.price, quantity: line.quantity })), { value: order.amount / 100 });
  }

  const total = subtotal - discount + giftTotal;
  const items = resolved.map(({ product, colour, line }) => ({ id: product.id, variantId: colour.id, quantity: line.quantity }));
  const stockProblem = products.some(({ colour, quantity }) => colour.stock < quantity);
  const signIn = () => { noteJourney("signin"); router.push("/account?next=%2Fcheckout"); };
  const rows = <>
    <SubtotalRows />
    {discount > 0 && <div className="cart-discount"><span>Coupon {coupon?.code}</span><span>−{money(discount)}</span></div>}
    {giftTotal > 0 && <div><span>{giftOffer?.title}{count > 1 && ` × ${count}`}</span><span>{money(giftTotal)}</span></div>}
    <FreeRows page={productPage} />
  </>;
  const totals = <div className="bag-totals">
    {step === "checkout" ? <div className="bag-totals-top"><TotalsPhotos /><div className="bag-totals-rows">{rows}</div></div> : rows}
    <div className="bag-total"><span>Total</span><strong>{money(total)}</strong></div>
    <TaxNote page={productPage} />
    {discount > 0 && <YouSave page={productPage} amount={money(discount)} />}
  </div>;
  const unpaid = savedCheckout && <div className="bag-unpaid" role="status">
    <strong>{savedCheckout.orderId ? `Unpaid order ${savedCheckout.orderId.slice(0, 8).toUpperCase()}` : "Checkout started"}</strong>
    <p>{paymentStatus === "payment_failed" ? "The last payment didn't go through. You can try again." : savedCheckout.orderId ? "This order is saved for 1 hour and hasn't been paid. Changing your bag and paying again cancels it." : "Continue with the same bag to resume it."}</p>
    {savedCheckout.orderId && <div className="bag-unpaid-actions">
      <button type="button" className="retry-order-button" disabled={busy} onClick={() => void retrySavedCheckout()}>Retry payment</button>
      <button type="button" className="sync-order-button" disabled={busy} onClick={() => void syncSavedCheckout()}>{busy ? "Checking…" : "Check payment"}</button>
      <button type="button" className="sync-order-button" disabled={busy} onClick={() => void cancelUnpaid()}>Cancel order</button>
    </div>}
  </div>;
  const help = <a className="bag-help" href={whatsappLink("Hi Kalacar, I need help with my order or payment.")} target="_blank" rel="noreferrer">Need help? WhatsApp {SUPPORT_WHATSAPP.display} <External /></a>;

  if (openingOrder) return <div className="bag-page"><div className="bag-empty" role="status"><p>Payment confirmed. Opening your order…</p></div></div>;

  return <div className="bag-page">
    {step === "checkout" && productPage.secureCheckout.show ? <SecureCheckoutTitle secure={productPage.secureCheckout} /> : <>
      <p className="eyebrow">{step === "cart" ? "YOUR SELECTION" : "SECURE CHECKOUT"}</p>
      <h1>{step === "cart" ? "Your bag" : "Checkout"}</h1>
    </>}
    {step === "checkout" && <LeaveSurvey enabled={resolved.length > 0} leadId={leadId} />}
    {testPayments && <p className="bag-test-note">Test mode: no real payment is taken.</p>}
    {notice && <p className="account-message" role="status">{notice}</p>}
    {unpaid}
    {catalogueError ? <div className="bag-empty" role="alert">
      <p>{catalogueError}</p><p>Your bag is saved in this browser. We can&apos;t confirm prices and stock right now, so checkout is unavailable.</p>
    </div> : catalogueLoading ? <div className="bag-empty" role="status"><p>Checking current prices and stock…</p></div>
    : products.length === 0 ? <div className="bag-empty">
      <BagIcon size={34} />
      <p>{lines.length ? "The items you saved are no longer available." : "Your bag is empty."}</p>
      {lines.length > 0 && <button type="button" className="remove-button" onClick={clear}>Clear saved bag</button>}
      <Link className="checkout-demo-button" href="/#catalogue">Browse murtis</Link>
    </div> : <div className="bag-page-grid">
      <section className="bag-page-items" aria-label="Items in your bag"><BagLines />{step === "cart" && help}</section>
      {step === "cart" ? <aside className="bag-page-side">
        <h2>Order summary</h2>
        <div className="checkout-form bag-checkout">
          <GiftChoice />
          <DeliveryLine page={productPage} />
          {totals}
          <p className="bag-summary-note">Add delivery details and coupons on the next step.</p>
          <TrustLine page={productPage} />
          <Link className={`checkout-demo-button bag-pay${stockProblem ? " disabled" : ""}`} href="/checkout" aria-disabled={stockProblem || undefined} onClick={e => { if (stockProblem) e.preventDefault(); }}>Proceed to checkout <ArrowRight /></Link>
        </div>
      </aside> : <aside className="bag-page-side">
        <h2>Delivery and payment</h2>
        <form className="checkout-form bag-checkout" onSubmit={startCheckout} onInvalidCapture={onMissing}>
          <GiftChoice />
          {!accountLoaded ? <p className="demo-checkout-message" role="status">Loading…</p> : <>
            {account ? <p className="account-checkout-note" data-clarity-mask="true">{updatesGoTo(account.email, customer.phone || account.phone)}</p> : <p className="guest-signin">Have an account? <button type="button" className="address-link" onClick={signIn}>Sign in</button> for saved addresses.</p>}
            {draftRestored && selectedAddress === "new" && <p className="draft-restored" role="status">We kept the address you were typing.<button type="button" className="address-link" onClick={() => { clearAddressDraft(); setDraftRestored(false); setCustomer(emptyAddress(account?.name, account?.phone)); }}>Clear it</button></p>}
            {account && savedAddresses.length > 0 && <fieldset className="checkout-address-picker" data-clarity-mask="true">
              <legend>Deliver to</legend>
              {savedAddresses.map(address => <label key={address.id} className={`address-card selectable${selectedAddress === address.id ? " selected" : ""}`}>
                <input type="radio" name="delivery-address" checked={selectedAddress === address.id} onChange={() => { setSelectedAddress(address.id); setCustomer(toDraft(address)); }} />
                <span className="address-card-top"><span className="address-chip">{address.label}</span>{address.isDefault && <span className="address-chip default">Default</span>}</span>
                <strong>{address.fullName}</strong>
                <span>{addressSummary(address)}</span>
                <span className="address-phone">{address.phone}</span>
              </label>)}
              <label className={`address-card selectable new${selectedAddress === "new" ? " selected" : ""}`}>
                <input type="radio" name="delivery-address" checked={selectedAddress === "new"} onChange={() => { setSelectedAddress("new"); setCustomer(emptyAddress(account.name, account.phone)); setSaveAddress(true); }} />
                <strong>+ Deliver to a new address</strong>
              </label>
              <Link className="address-manage" href="/account">Manage saved addresses</Link>
            </fieldset>}
            {selectedAddress === "new" && <>
              <AddressFields idPrefix="checkout" value={customer} onChange={setCustomer} showLabel={Boolean(account) && saveAddress} />
              {account && <label className="address-check"><input type="checkbox" checked={saveAddress} onChange={e => setSaveAddress(e.target.checked)} />Save this address for next time</label>}
            </>}
            {!account && <div className="guest-checkout">
              <label>Email<input type="email" required maxLength={190} autoComplete="email" inputMode="email" spellCheck={false} enterKeyHint="next" aria-describedby="guest-email-hint" value={guestEmail} onChange={e => setGuestEmail(e.target.value)} /></label>
              <p id="guest-email-hint" className="guest-email-hint">Your order confirmation and updates are sent here.</p>
            </div>}
            <CouponBox items={items} giftWrap={Boolean(giftOffer && wantGift)} applied={coupon} disabled={busy} onChange={(next, message) => { if (next) noteJourney("coupon", next.code); setCoupon(next); setCouponNote(message ?? ""); }} />
            {couponNote && <p className="coupon-error" role="status">{couponNote}</p>}
          </>}
          {totals}
          {error && <p className="demo-checkout-message bag-error" role="alert">{error}</p>}
          {accountLoaded && <>
            {verificationData && <button className="checkout-retry-button" type="button" disabled={busy} onClick={() => void verifyPayment(verificationData.orderId, verificationData.payment)}>{busy ? "Checking payment…" : "Retry payment verification"}</button>}
            <TrustLine page={productPage} />
            <button className="checkout-demo-button bag-pay" type="submit" disabled={busy || stockProblem}>{busy ? "Starting secure checkout…" : <PayLabel pay={productPage.payButton} total={money(total)} />}</button>
            <SecuredBy secured={productPage.securedBy} place="checkout" />
            <p className="checkout-policy-note">By paying, you agree to our <Link href="/terms">Terms</Link>. See <Link href="/shipping">Shipping</Link>, <Link href="/returns">Returns and refunds</Link> and <Link href="/privacy">Privacy</Link>.</p>
            {help}
          </>}
        </form>
      </aside>}
    </div>}
  </div>;
}

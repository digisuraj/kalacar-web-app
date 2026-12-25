"use client";

import { noteJourney } from "@/lib/journey";
import { noteStep } from "@/lib/visit-source";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { whatsappLink } from "@/data/support";
import { CloseMark, WhatsappMark } from "@/components/icons";
import { useSiteContent } from "@/components/site-content-provider";

const BUBBLE_KEY = "kalacar.whatsapp-bubble-closed";
const HIDDEN_ON = ["/order-confirmed"];
/** The button's height plus the Buy now bar below it, in pixels. */
const ROOM_FOR_BUTTON = 150;

/** On a product page: true once the whole buying box, down to the highlights at its end, is above where the button floats. */
function usePastBuyBox(watching: boolean, pathname: string) {
  const [past, setPast] = useState(false);
  useEffect(() => {
    if (!watching) return;
    const check = () => {
      // Pages visited earlier can stay in the document, hidden; only the box on screen counts.
      const box = [...document.querySelectorAll<HTMLElement>(".buy-box")].find(item => item.offsetParent !== null);
      setPast(Boolean(box && box.getBoundingClientRect().bottom < window.innerHeight - ROOM_FOR_BUTTON));
    };
    // Runs once straight away, then whenever the page grows (photos, reviews) as well as on scroll.
    const grown = new ResizeObserver(check);
    grown.observe(document.body);
    window.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check);
    return () => { grown.disconnect(); window.removeEventListener("scroll", check); window.removeEventListener("resize", check); setPast(false); };
  }, [watching, pathname]);
  return past;
}

/** Round WhatsApp button on every page. On a product page it waits until the buying box is scrolled past, and its message names the murti. */
export function WhatsappFloat() {
  const { productPage, ready } = useSiteContent();
  const pathname = usePathname();
  const [bubble, setBubble] = useState(false);
  const setting = productPage.whatsappFloat;
  const quiet = pathname === "/checkout" || pathname === "/cart";
  const onProduct = pathname.startsWith("/products/");
  const waiting = !usePastBuyBox(onProduct && ready && setting.show, pathname) && onProduct;
  useEffect(() => {
    if (!ready || !setting.show || !setting.label || quiet || waiting) { setBubble(false); return; }
    let closed = false;
    try { closed = sessionStorage.getItem(BUBBLE_KEY) === "1"; } catch { /* storage blocked: show it */ }
    if (closed) return;
    const timer = setTimeout(() => setBubble(true), 4000);
    return () => clearTimeout(timer);
  }, [ready, setting.show, setting.label, quiet, waiting]);
  if (!ready || !setting.show || waiting || HIDDEN_ON.includes(pathname)) return null;
  const closeBubble = () => { setBubble(false); try { sessionStorage.setItem(BUBBLE_KEY, "1"); } catch { /* fine */ } };
  const open = () => {
    const product = onProduct ? document.querySelector("h1")?.textContent?.trim() : "";
    noteStep("whatsapp"); noteJourney("whatsapp");
    window.open(whatsappLink(product ? setting.productMessage.replaceAll("{product}", product) : setting.message), "_blank", "noopener,noreferrer");
    closeBubble();
  };
  return <div className={`whatsapp-float${onProduct ? " raised" : ""}`}>
    {bubble && <div className="whatsapp-bubble" role="status">
      <button type="button" className="whatsapp-bubble-text" onClick={open}>{setting.label}</button>
      <button type="button" className="whatsapp-bubble-close" aria-label="Close" onClick={closeBubble}><CloseMark size={14} /></button>
    </div>}
    <button type="button" className="whatsapp-float-button" aria-label="Chat with us on WhatsApp" onClick={open}><WhatsappMark /></button>
  </div>;
}

"use client";

import Image from "next/image";
import { money } from "@/components/bag-lines";
import { Icon } from "@/components/trust";
import { pairSaving } from "@/lib/pair-offer";
import type { PairOffer } from "@/lib/pair-offer";

/** One full-width card. Tapping it goes straight to checkout with two at the offer price. */
export function PairOfferCard({ offer, price, image, onBuy }: { offer: PairOffer; price: number; image: string; onBuy: () => void }) {
  const saving = pairSaving(price, offer);
  if (!saving) return null;
  const tag = offer.tag.replaceAll("{amount}", money(saving));
  return <button type="button" className={`pair-offer${tag ? " has-tag" : ""}`} onClick={onBuy}>
    {tag && <span className="pair-offer-tag">{tag}</span>}
    <span className="pair-offer-main">
      <span className="pair-offer-photos" aria-hidden="true">{[0, 1].map(key => <span key={key}><Image src={image} alt="" fill sizes="48px" /></span>)}</span>
      <span className="pair-offer-name"><b>{offer.title}</b>{offer.note && <small>{offer.note}</small>}</span>
      <span className="pair-offer-price"><b>{money(offer.price)}</b><del>{money(price * 2)}</del></span>
    </span>
    {offer.line && <span className="pair-offer-line"><Icon name={offer.icon} size={20} /><span>{offer.line}</span></span>}
  </button>;
}

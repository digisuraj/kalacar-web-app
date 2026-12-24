"use client";

import Image from "next/image";
import Link from "next/link";
import { useCart } from "@/components/cart-provider";
import { CloseMark, GiftIcon } from "@/components/icons";
import { lineTotal } from "@/lib/pair-offer";
import { productPath } from "@/lib/permalinks";

export const money = (amount: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(amount);

/** Bag items, used by both the drawer and the bag page, so they always show and change the same bag. */
export function BagLines({ onNavigate }: { onNavigate?: () => void }) {
  const { resolved, setQuantity, remove, changeColour, canAdd } = useCart();
  return <div className="bag-lines">
    {resolved.map(({ key, product: item, colour, line }) => <article className="bag-line" key={key}>
      <Link className="bag-line-image" href={`${productPath(item)}?colour=${colour.id}`} onClick={onNavigate}>
        <Image src={colour.gallery[0] ?? item.image} alt={`${item.name}${item.variants.length > 1 ? ` in ${colour.name}` : ""}`} fill sizes="88px" />
      </Link>
      <div className="bag-line-info">
        <div className="bag-line-head">
          <h3><Link href={`${productPath(item)}?colour=${colour.id}`} onClick={onNavigate}>{item.name}</Link></h3>
          <button className="bag-remove" type="button" aria-label={`Remove ${item.name}`} onClick={() => remove(key)}><CloseMark size={14} /></button>
        </div>
        {item.variants.length > 1 && <label className="cart-colour"><span className="colour-dot" style={{ background: colour.swatch }} aria-hidden="true" /><span className="sr-only">Colour</span>
          <select aria-label={`Colour for ${item.name}`} value={colour.id} onChange={e => changeColour(key, e.target.value)}>
            {item.variants.map(option => <option key={option.id} value={option.id} disabled={option.stock < 1 && option.id !== colour.id}>{option.name}{option.stock < 1 ? " — sold out" : option.price !== colour.price ? ` — ${money(option.price)}` : ""}</option>)}
          </select></label>}
        {colour.stock < line.quantity
          ? <p className="cart-stock-warning" role="alert">Only {colour.stock} left in {colour.name}. Lower the quantity to check out.</p>
          : !canAdd(item.id, colour.id) && <p className="bag-limit-note">That&apos;s all we have in stock.</p>}
        {/* Two rows of two: one piece's price and the quantity, then the usual total struck out and what is charged. */}
        <div className="bag-line-row">
          <p className="bag-line-price">{money(colour.price)}{colour.originalPrice > colour.price && <del>{money(colour.originalPrice)}</del>}</p>
          <div className="quantity-control" role="group" aria-label={`Quantity for ${item.name}`}>
            <button type="button" onClick={() => setQuantity(key, line.quantity - 1)} aria-label="Decrease quantity">−</button>
            <span>{line.quantity}</span>
            <button type="button" disabled={!canAdd(item.id, colour.id)} onClick={() => setQuantity(key, line.quantity + 1)} aria-label="Increase quantity">+</button>
          </div>
        </div>
        <div className="bag-line-row bag-line-total">
          {lineTotal(colour.price, line.quantity, item.pairOffer) < colour.price * line.quantity && <del>{money(colour.price * line.quantity)}</del>}
          <strong>{money(lineTotal(colour.price, line.quantity, item.pairOffer))}</strong>
        </div>
      </div>
    </article>)}
  </div>;
}

/** Subtotal at the usual prices, then what the "Buy 2" offer takes off. */
export function SubtotalRows() {
  const { subtotal, pairSaving } = useCart();
  return <>
    <div><span>Subtotal</span><span>{money(subtotal + pairSaving)}</span></div>
    {pairSaving > 0 && <div className="pair-saving"><span>Buy 2 offer</span><span>−{money(pairSaving)}</span></div>}
  </>;
}

/** Small photos of what is being paid for, beside the totals at checkout: one large, or up to four small. */
export function TotalsPhotos() {
  const { resolved } = useCart();
  const shown = resolved.slice(0, 4);
  if (!shown.length) return null;
  return <span className={`bag-totals-photos${shown.length > 1 ? " several" : ""}`} aria-hidden="true">{shown.map(({ key, product, colour }) => <span key={key}><Image src={colour.gallery[0] ?? product.image} alt="" fill sizes="68px" /></span>)}</span>;
}

export function GiftChoice() {
  const { giftOffer, wantGift, setWantGift, count } = useCart();
  if (!giftOffer) return null;
  return <label className={`gift-option${wantGift ? " selected" : ""}`}>
    <input type="checkbox" checked={wantGift} onChange={e => setWantGift(e.target.checked)} />
    <GiftIcon />
    <span><b>{giftOffer.title}</b>{giftOffer.description && <small>{giftOffer.description}</small>}</span>
    <strong>{giftOffer.price > 0 ? (count > 1 ? `+${money(giftOffer.price)} each` : `+${money(giftOffer.price)}`) : "Free"}</strong>
  </label>;
}

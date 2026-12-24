import { TRUST_ICONS } from "@/data/site-content";
import type { TrustIcon } from "@/data/site-content";

/** "Buy 2" card on the product page: two pieces of the same murti and colour at one price. The owner edits every word of it with the product. */
export type PairOffer = {
  show: boolean;
  /** Price for the two together, in rupees. */
  price: number;
  title: string; note: string;
  /** Small label on the card's edge. {amount} becomes what the customer saves. */
  tag: string;
  /** The line at the bottom of the card, and the icon before it. */
  line: string; icon: TrustIcon;
};
export const DEFAULT_PAIR_OFFER: PairOffer = { show: false, price: 0, title: "Buy 2", note: "One + One", tag: "Save {amount}", line: "Buy one for yourself and one for a friend", icon: "gift" };
export const PAIR_TEXT_MAX = { title: 24, note: 30, tag: 24, line: 60 } as const;

const MAX_PRICE = 1_000_000;

/** Reads a saved offer. Anything missing or unusable takes its default, and without a price the card stays off. */
export function readPairOffer(value: unknown): PairOffer {
  let raw = value;
  if (typeof raw === "string") { try { raw = JSON.parse(raw) as unknown; } catch { raw = null; } }
  const saved = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof PairOffer, unknown>>;
  const words = (key: keyof typeof PAIR_TEXT_MAX) => typeof saved[key] === "string" ? (saved[key] as string).trim().slice(0, PAIR_TEXT_MAX[key]) : DEFAULT_PAIR_OFFER[key];
  const price = Number.isSafeInteger(saved.price) && Number(saved.price) > 0 && Number(saved.price) <= MAX_PRICE ? Number(saved.price) : 0;
  return {
    show: saved.show === true && price > 0, price, title: words("title") || DEFAULT_PAIR_OFFER.title, note: words("note"), tag: words("tag"), line: words("line"),
    icon: TRUST_ICONS.includes(saved.icon as TrustIcon) ? saved.icon as TrustIcon : DEFAULT_PAIR_OFFER.icon,
  };
}

/** Checks what the owner typed in the product form. `prices` are the prices of the colours visible in the shop. */
export function parsePairOffer(raw: string, prices: number[]): { error: string } | { value: PairOffer } {
  let input: unknown;
  try { input = JSON.parse(raw) as unknown; } catch { return { error: "The Buy 2 offer could not be read." }; }
  const offer = readPairOffer(input), wantsShow = Boolean(input && typeof input === "object" && (input as { show?: unknown }).show === true);
  if (!wantsShow) return { value: offer };
  if (!offer.price) return { error: "Buy 2: enter the price for two in whole rupees." };
  const limit = Math.min(...prices) * 2;
  if (offer.price >= limit) return { error: `Buy 2: the price for two must be less than ₹${limit}, the price of two bought separately.` };
  return { value: offer };
}

/** What two pieces save at this price, or 0 when the offer is off or wouldn't be cheaper. */
export const pairSaving = (price: number, offer: PairOffer | null | undefined) => offer?.show && offer.price > 0 ? Math.max(0, price * 2 - offer.price) : 0;

/** Every full pair gets the offer price; a piece left over is charged as usual. The shop, bag, coupon and payment all use this. */
export const lineSaving = (price: number, quantity: number, offer: PairOffer | null | undefined) => Math.floor(quantity / 2) * pairSaving(price, offer);
export const lineTotal = (price: number, quantity: number, offer: PairOffer | null | undefined) => price * quantity - lineSaving(price, quantity, offer);

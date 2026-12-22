"use client";

import { useEffect } from "react";
import { useCart } from "@/components/cart-provider";
import type { StoreItem } from "@/data/catalogue";

/** Hands the shop the products that came with the page, so it doesn't wait for a second request to show them. */
export function CatalogueSeed({ products }: { products: StoreItem[] }) {
  const { seedProducts } = useCart();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- once, with what came with the page
  useEffect(() => { seedProducts(products); }, [seedProducts]);
  return null;
}

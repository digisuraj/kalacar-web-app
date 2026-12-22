import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { CartProvider } from "@/components/cart-provider";
import ProductDetailClient from "@/components/product-detail-client";
import type { StoreItem } from "@/data/catalogue";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => undefined }), usePathname: () => "/products/krishna" }));

const item = { id: "k", slug: "krishna", name: "Test Krishna", deity: "Krishna", image: "/a.webp", gallery: ["/a.webp"], imageAlt: "", placement: "", price: 699, originalPrice: 699, stock: 3, variants: [{ id: "blue", name: "Blue", swatch: "#00f", gallery: ["/a.webp"], price: 699, originalPrice: 699, stock: 3, sort: 0, active: true }] } as unknown as StoreItem;
const page = (initialProduct?: StoreItem) => renderToString(createElement(CartProvider, null, createElement(ProductDetailClient, { slug: "krishna", initialProduct })));

describe("the product page as it leaves the server", () => {
  it("already shows the murti, its price and a working Add to bag", () => {
    const html = page(item);
    expect(html).toContain("Test Krishna");
    expect(html).toContain("₹699");
    expect(html).toContain("Add to bag");
    expect(html).not.toMatch(/Loading product|Out of stock|In your bag/);
  });
  it("waits for the live list when the product couldn't be read", () => expect(page()).toContain("Loading product"));
});

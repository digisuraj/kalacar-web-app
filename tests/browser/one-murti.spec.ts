import { expect, test } from "@playwright/test";
import { expectFits, mockShop, product, PRODUCTS } from "./mock-shop";
import { DEFAULT_BRAND, DEFAULT_FESTIVE, DEFAULT_HERO_SLIDE, DEFAULT_HOME, DEFAULT_INSTAGRAM, DEFAULT_PRODUCT_PAGE } from "../../src/data/site-content";

const photos = ["/placeholder.png?1", "/placeholder.png?2", "/placeholder.png?3", "/placeholder.png?4", "/placeholder.png?5"];
const colour = { id: "blue", name: "Blue", swatch: "#30a6df", gallery: photos, price: 699, originalPrice: 699, stock: 9, sort: 0, active: true };
const ONLY = { ...product("krishna", "Cute Krishna Holding Bansuri", "Krishna", [colour]), gallery: photos, price: 699, originalPrice: 699, badge: "Best Selling", tagline: "A cute Krishna standing with a bansuri in hand, looking straight into the eyes of the devotee." };
const content = { home: { ...DEFAULT_HOME, hero: { ...DEFAULT_HOME.hero, show: true, slides: [{ ...DEFAULT_HERO_SLIDE, productId: "krishna", explore: { show: true, label: "Explore", link: "#catalogue" } }] } }, productPage: DEFAULT_PRODUCT_PAGE, collections: [], instagram: DEFAULT_INSTAGRAM, festive: DEFAULT_FESTIVE, brand: DEFAULT_BRAND };

test("one murti: no categories or Explore buttons that lead back to it; they return with a second murti", async ({ page }, info) => {
  const state = await mockShop(page, { products: [ONLY], content });
  await page.goto("/");
  await expect(page.locator(".home-hero-buy")).toBeVisible();
  await expect(page.locator(".home-hero-explore")).toHaveCount(0);
  if (info.project.name === "phone") {
    await page.getByRole("button", { name: "Open menu" }).click();
    const menu = page.getByRole("dialog", { name: "Menu" });
    await expect(menu.getByRole("link", { name: "Account & orders" })).toBeVisible();
    await expect(menu.getByText("All murtis")).toHaveCount(0);
    await expect(menu.getByText("Shop by category")).toHaveCount(0);
    await page.screenshot({ path: "test-results/one-menu.png" });
  }
  await page.goto("/products/krishna");
  await expect(page.getByRole("heading", { name: "Cute Krishna Holding Bansuri", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "Explore more murtis" })).toHaveCount(0);
  await page.screenshot({ path: `test-results/one-product-${info.project.name}.png` });
  state.products = [ONLY, ...PRODUCTS];
  await page.reload();
  await expect(page.getByRole("link", { name: "Explore more murtis" })).toBeVisible();
  await page.goto("/");
  await expect(page.locator(".home-hero-explore")).toBeVisible();
});

test("phone: five photos stay in one row and the price shows without scrolling", async ({ page }, info) => {
  test.skip(info.project.name !== "phone");
  await mockShop(page, { products: [ONLY], content });
  for (const [width, height] of [[320, 700], [360, 700], [390, 740]] as const) {
    await page.setViewportSize({ width, height });
    await page.goto("/products/krishna");
    const thumbs = page.locator(".detail-thumbnail");
    await expect(thumbs).toHaveCount(5);
    const boxes = await thumbs.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect()).map(box => ({ top: Math.round(box.top), right: box.right })));
    expect(new Set(boxes.map(box => box.top)).size).toBe(1);
    expect(Math.max(...boxes.map(box => box.right))).toBeLessThanOrEqual(width);
    const price = (await page.locator(".detail-price").boundingBox())!, bar = (await page.locator(".sticky-buy-bar").boundingBox())!;
    expect(price.y + price.height).toBeLessThanOrEqual(bar.y);
    await page.screenshot({ path: `test-results/one-phone-${width}.png` });
    await expectFits(page);
  }
});

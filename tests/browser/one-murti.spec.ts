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

test("Buy now never doubles the bag: after Add to bag, and when pressed again", async ({ page }) => {
  await mockShop(page, { products: [ONLY], content });
  await page.addInitScript(() => localStorage.setItem("kalacar.leave-survey-shown-at", String(Date.now())));
  const inBag = () => page.evaluate(() => (JSON.parse(localStorage.getItem("kalacar-demo-cart-v1") ?? "[]") as { quantity: number }[]).reduce((sum, line) => sum + line.quantity, 0));
  const buy = page.locator(".detail-copy").getByRole("button", { name: /Buy now/ });
  await page.goto("/products/krishna");
  await page.locator(".detail-add-button").click();
  await expect.poll(inBag).toBe(1);
  await page.locator(".bag-close").click();
  for (let i = 0; i < 2; i++) {
    await page.goto("/products/krishna");
    await buy.click();
    await expect(page).toHaveURL(/\/checkout$/);
    expect(await inBag()).toBe(1);
  }
  // Choosing three makes it three, counting the one already there.
  await page.goto("/products/krishna");
  const more = page.locator(".detail-copy").getByRole("button", { name: "Increase quantity" });
  await more.click(); await more.click();
  await buy.click();
  await expect(page).toHaveURL(/\/checkout$/);
  expect(await inBag()).toBe(3);
  // The home page's Buy now doesn't add either.
  await page.goto("/");
  await page.locator(".home-hero-buy").click();
  await expect(page.locator(".bag-drawer.open")).toBeVisible();
  expect(await inBag()).toBe(3);
});

test("home shows the only murti once, in the big card; the list returns with a second murti", async ({ page }, info) => {
  const home = { ...content.home, catalogue: { ...content.home.catalogue, show: true }, spotlight: { ...content.home.spotlight, show: true, productId: "krishna" } };
  const state = await mockShop(page, { products: [ONLY], content: { ...content, home } });
  await page.goto("/#catalogue");
  await expect(page.locator("#catalogue .spotlight")).toBeVisible();
  await expect(page.locator(".catalogue-section")).toHaveCount(0);
  await page.screenshot({ path: `test-results/one-home-${info.project.name}.png`, fullPage: true });
  state.products = [ONLY, ...PRODUCTS];
  await page.goto("/");
  await expect(page.locator(".catalogue-section .product-card")).toHaveCount(4);
});

test("opening and closing the bag before the shop has finished loading, or closing it twice, doesn't ask \"Before you go\"", async ({ page }) => {
  await mockShop(page, { products: [ONLY], content });
  // The owner's settings arrive late, as on a slow phone.
  let release = () => {};
  const late = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/site-content", async route => { await late; await route.fallback(); });
  await page.goto("about:blank");
  await page.goto("/products/krishna");
  await page.locator(".detail-add-button").click();
  await expect(page.locator(".bag-drawer.open")).toBeVisible();
  release();
  await page.waitForTimeout(600);
  await page.locator(".bag-close").evaluate(button => { (button as HTMLElement).click(); (button as HTMLElement).click(); });
  await expect(page.locator(".bag-drawer.open")).toHaveCount(0);
  await page.waitForTimeout(500);
  await expect(page.getByRole("dialog", { name: "Before you go" })).toHaveCount(0);
  await expect(page).toHaveURL(/\/products\/krishna/);
  // Really leaving still asks.
  await page.goBack();
  await expect(page.getByRole("dialog", { name: "Before you go" })).toBeVisible();
});

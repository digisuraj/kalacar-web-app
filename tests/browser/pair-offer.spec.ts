import { expect, test } from "@playwright/test";
import { PRODUCTS, expectFits, mockShop, watchErrors } from "./mock-shop";

const offer = { show: true, price: 1799, title: "Buy 2", note: "One + One", tag: "Save {amount}", line: "One for you, one for your loved one", icon: "gift" };
const withOffer = (change: object = {}) => PRODUCTS.map(product => product.id === "krushna" ? { ...product, pairOffer: { ...offer, ...change } } : product);

for (const [name, width] of [["phone", 390], ["small phone", 340], ["desktop", 1280]] as const) test(`Buy 2 sets the quantity and price, and the bag charges it (${name})`, async ({ page }) => {
  await page.setViewportSize({ width, height: 850 });
  const errors = watchErrors(page);
  await mockShop(page, { products: withOffer() });
  await page.goto("/products/krushna");
  const card = page.getByRole("button", { name: /Buy 2/ });
  await expect(card).toContainText("Save ₹199");
  await expect(card).toContainText("One for you, one for your loved one");
  await expect(card).toHaveAttribute("aria-pressed", "false");
  // One full-width card, not two side by side.
  const box = await page.locator(".buy-box").boundingBox(), cardBox = await card.boundingBox();
  expect(cardBox!.width).toBeGreaterThan(box!.width - 36);
  await expectFits(page);
  await card.click();
  await expect(card).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".detail-price")).toContainText("₹1,799");
  await expect(page.locator(".quantity-control").first()).toContainText("2");
  await page.screenshot({ path: `test-results/pair-${name.replace(" ", "-")}.png`, fullPage: true });
  await page.locator(".detail-add-button").click();
  const totals = page.locator(".bag-drawer .bag-totals");
  await expect(totals).toContainText("Buy 2 offer");
  await expect(totals.locator(".bag-total")).toContainText("₹1,799");
  await page.screenshot({ path: `test-results/pair-bag-${name.replace(" ", "-")}.png` });
  expect(errors).toEqual([]);
});

test("choosing 2 with the + button gives the same price, 3 adds one at the usual price, and tapping again goes back to one", async ({ page }) => {
  await mockShop(page, { products: withOffer() });
  await page.goto("/products/krushna");
  const card = page.getByRole("button", { name: /Buy 2/ }), price = page.locator(".detail-price"), more = page.getByRole("button", { name: "Increase quantity" });
  await more.click();
  await expect(card).toHaveAttribute("aria-pressed", "true");
  await expect(price).toContainText("₹1,799");
  await more.click();
  await expect(price).toContainText("₹2,798");
  await card.click();
  await expect(card).toHaveAttribute("aria-pressed", "false");
  await expect(price).toContainText("₹999");
});

test("no card when the offer is off, not cheaper, or fewer than two are in stock", async ({ page }) => {
  const state = await mockShop(page, { products: withOffer({ show: false }) });
  for (const products of [withOffer({ show: false }), withOffer({ price: 1998 }), withOffer().map(p => ({ ...p, variants: p.variants.map(v => ({ ...v, stock: 1 })) })), PRODUCTS]) {
    state.products = products;
    await page.goto("/products/krushna");
    await expect(page.locator(".detail-add-button")).toBeVisible();
    await expect(page.locator(".pair-offer")).toHaveCount(0);
  }
});

test("Buy 2 fills the bag up to two, never a third", async ({ page }) => {
  // The "Before you go" panel has its own tests.
  await page.addInitScript(() => localStorage.setItem("kalacar.leave-survey-shown-at", String(Date.now())));
  await mockShop(page, { products: withOffer() });
  await page.goto("/products/krushna");
  const count = page.locator(".in-cart-note"), add = page.locator(".detail-add-button"), close = page.locator(".bag-close");
  await add.click(); await close.click();
  await expect(count).toHaveText("1 in your bag");
  await page.locator(".pair-offer").click();
  await expect(page.locator(".pair-offer")).toHaveAttribute("aria-pressed", "true");
  for (let i = 0; i < 2; i++) {
    await add.click();
    await expect(page.locator(".bag-drawer .bag-total")).toContainText("₹1,799");
    await close.click();
    await expect(count).toHaveText("2 in your bag");
  }
  await page.locator(".buy-now-button").click();
  await expect(page).toHaveURL(/\/checkout/);
  await expect(page.locator("main.cart-page")).toContainText("₹1,799");
  await expect(page.locator("main.cart-page")).not.toContainText("₹2,798");
});

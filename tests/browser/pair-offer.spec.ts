import { expect, test } from "@playwright/test";
import { PRODUCTS, expectFits, mockShop, watchErrors } from "./mock-shop";

const offer = { show: true, price: 1799, title: "Buy 2", note: "One + One", tag: "Save {amount}", line: "One for you, one for your loved one", icon: "gift" };
const CHECKOUT = "main.cart-page";
const withOffer = (change: object = {}) => PRODUCTS.map(product => product.id === "krushna" ? { ...product, pairOffer: { ...offer, ...change } } : product);

for (const [name, width] of [["phone", 390], ["small phone", 340], ["desktop", 1280]] as const) test(`Buy 2 goes straight to checkout with two at the offer price (${name})`, async ({ page }) => {
  await page.setViewportSize({ width, height: 850 });
  const errors = watchErrors(page);
  await mockShop(page, { products: withOffer() });
  await page.goto("/products/krushna");
  const card = page.getByRole("button", { name: /Buy 2/ }), checkout = page.locator(CHECKOUT);
  await expect(card).toContainText("Save ₹199");
  await expect(card).toContainText("One for you, one for your loved one");
  // One full-width card, not two side by side.
  const box = await page.locator(".buy-box").boundingBox(), cardBox = await card.boundingBox();
  expect(cardBox!.width).toBeGreaterThan(box!.width - 36);
  await expectFits(page);
  await page.screenshot({ path: `test-results/pair-${name.replace(" ", "-")}.png`, fullPage: true });
  await card.click();
  await expect(page).toHaveURL(/\/checkout/);
  await expect(checkout.locator(".quantity-control").first()).toContainText("2");
  await expect(checkout.locator(".bag-totals")).toContainText("Buy 2 offer");
  await expect(checkout.locator(".bag-total")).toContainText("₹1,799");
  await expect(checkout.locator(".bag-pay")).toContainText("₹1,799");
  await expectFits(page);
  await page.screenshot({ path: `test-results/pair-checkout-${name.replace(" ", "-")}.png` });
  expect(errors).toEqual([]);
});

test("choosing 2 with the + button gives the same price, and 3 adds one at the usual price", async ({ page }) => {
  await mockShop(page, { products: withOffer() });
  await page.goto("/products/krushna");
  const price = page.locator(".detail-price"), more = page.getByRole("button", { name: "Increase quantity" });
  await more.click();
  await expect(price).toContainText("₹1,799");
  await more.click();
  await expect(price).toContainText("₹2,798");
});

test("an emptied small text is hidden, the rest of the card stays", async ({ page }) => {
  await mockShop(page, { products: withOffer({ note: "" }) });
  await page.goto("/products/krushna");
  await expect(page.locator(".pair-offer-name b")).toHaveText("Buy 2");
  await expect(page.locator(".pair-offer-name small")).toHaveCount(0);
  await page.locator(".pair-offer").screenshot({ path: "test-results/pair-no-note.png" });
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

for (const have of [1, 2, 3]) test(`Buy 2 makes it exactly two when ${have} already in the bag`, async ({ page }) => {
  // The "Before you go" panel has its own tests.
  await page.addInitScript(() => localStorage.setItem("kalacar.leave-survey-shown-at", String(Date.now())));
  await mockShop(page, { products: withOffer() });
  await page.goto("/products/krushna");
  for (let i = 1; i < have; i++) await page.getByRole("button", { name: "Increase quantity" }).click();
  await page.locator(".detail-add-button").click();
  await page.locator(".bag-close").click();
  await expect(page.locator(".in-cart-note")).toHaveText(`${have} in your bag`);
  await page.locator(".pair-offer").dblclick();
  await expect(page).toHaveURL(/\/checkout/);
  await expect(page.locator(`${CHECKOUT} .bag-total`)).toContainText("₹1,799");
  await expect(page.locator(CHECKOUT)).not.toContainText("₹2,798");
});

test("checkout: price and quantity in one row, struck and real totals under them, help last, and the photo beside the totals", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await mockShop(page, { products: withOffer().map(p => ({ ...p, name: "Cute Krishna Holding Bansuri", originalPrice: 999, variants: p.variants.map(v => ({ ...v, originalPrice: 999 })) })) });
  await page.goto("/products/krushna");
  await page.locator(".pair-offer").click();
  await expect(page).toHaveURL(/\/checkout/);
  const line = page.locator(`${CHECKOUT} .bag-line`);
  await line.getByRole("button", { name: "Increase quantity" }).click();
  const total = line.locator(".bag-line-total strong"), old = line.locator(".bag-line-total del");
  await expect(total).toHaveText("₹2,798");
  await expect(old).toHaveText("₹2,997");
  const box = async (locator: typeof line) => (await locator.boundingBox())!;
  const quantity = await box(line.locator(".quantity-control")), oldBox = await box(old), totalBox = await box(total);
  const price = await box(line.locator(".bag-line-price")), name = await box(line.locator("h3"));
  // Side by side even at 320px, with the name on two lines.
  expect(quantity.x).toBeGreaterThan(price.x + price.width);
  expect(Math.abs(quantity.y + quantity.height / 2 - (price.y + price.height / 2))).toBeLessThan(4);
  expect(name.height).toBeLessThan(48);
  expect(totalBox.y).toBeGreaterThanOrEqual(quantity.y + quantity.height);
  expect(oldBox.x + oldBox.width).toBeLessThan(totalBox.x);
  const form = page.locator("form.bag-checkout");
  await expect(form.locator(".bag-totals-photos img")).toHaveCount(1);
  await expect(page.locator(`${CHECKOUT} .bag-help`)).toHaveCount(1);
  expect((await box(form.locator(".bag-help"))).y).toBeGreaterThan((await box(form.locator(".checkout-policy-note"))).y);
  await expectFits(page);
});

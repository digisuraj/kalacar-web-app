import { expect, test, type Page } from "@playwright/test";
import { mockShop } from "./mock-shop";

// Which ad a shopper came from, and how far they got. The shop's API is mocked.
type Sent = { id: string; code: string; campaign: string; step: string };
async function watchVisits(page: Page) {
  const sent: Sent[] = [];
  await page.route("**/api/visit", route => { sent.push(route.request().postDataJSON() as Sent); return route.fulfill({ json: { ok: true } }); });
  return sent;
}
const steps = (sent: Sent[]) => sent.map(item => `${item.code} ${item.step}`);

test("a shopper from an ad is followed from the visit to the order, once per step", async ({ page }) => {
  await mockShop(page, { user: { id: "u1", name: "Test Buyer", email: "buyer@example.test", phone: "9876543210" } });
  const sent = await watchVisits(page);
  await page.route("**/api/account/addresses", route => route.fulfill({ json: { addresses: [{ id: "a1", isDefault: true, label: "Home", fullName: "Test Buyer", phone: "9876543210", address: "1 Temple Road", city: "Pune", state: "Maharashtra", landmark: "", instructions: "", pincode: "411001" }] } }));
  let order: { visit?: { id: string; code: string } } = {};
  await page.route("**/api/checkout/orders", route => { order = route.request().postDataJSON() as typeof order; return route.fulfill({ status: 409, json: { error: "Stopped here by the test." } }); });
  await page.goto("/products/krushna?utm_source=ig&utm_campaign=Launch&utm_content=Krishna%20Reel%201&fbclid=abc");
  await expect.poll(() => steps(sent)).toEqual(["krishna-reel-1 visit", "krishna-reel-1 product"]);
  // Opening the page again, without the ad in the address, still belongs to that ad and isn't counted twice.
  await page.goto("/products/krushna");
  await page.locator(".product-buy-row, .detail-copy").getByRole("button", { name: "Buy now" }).first().click();
  await expect(page).toHaveURL(/\/checkout$/);
  await expect.poll(() => steps(sent)).toEqual(["krishna-reel-1 visit", "krishna-reel-1 product", "krishna-reel-1 bag", "krishna-reel-1 checkout"]);
  await page.getByRole("button", { name: /^Pay / }).click();
  await expect.poll(() => order.visit).toEqual({ id: sent[0].id, code: "krishna-reel-1" });
  expect(new Set(sent.map(item => item.id)).size).toBe(1);
  expect(sent[0].campaign).toBe("launch");
});

test("the last ad gets the credit; a plain Instagram link doesn't take it away", async ({ page }) => {
  await mockShop(page);
  const sent = await watchVisits(page);
  await page.goto("/?utm_content=reel-1");
  await expect.poll(() => steps(sent)).toEqual(["reel-1 visit"]);
  await page.goto("/?fbclid=bio");
  await page.goto("/products/krushna");
  await expect.poll(() => steps(sent)).toEqual(["reel-1 visit", "reel-1 product"]);
  await page.goto("/products/krushna?utm_content=reel-2");
  await expect.poll(() => steps(sent)).toEqual(["reel-1 visit", "reel-1 product", "reel-2 visit", "reel-2 product"]);
});

test("visitors who didn't come from an ad aren't counted, and a failed count doesn't affect the shop", async ({ page }) => {
  await mockShop(page);
  const sent = await watchVisits(page);
  await page.goto("/products/krushna");
  await expect(page.getByRole("heading", { name: "Test Krushna" }).first()).toBeVisible();
  await page.waitForTimeout(400);
  expect(sent).toEqual([]);
  await page.unroute("**/api/visit");
  await page.route("**/api/visit", route => route.abort());
  await page.goto("/products/krushna?ad=reel-9");
  await page.locator(".product-buy-row, .detail-copy").getByRole("button", { name: "Buy now" }).first().click();
  await expect(page).toHaveURL(/\/checkout$/);
});

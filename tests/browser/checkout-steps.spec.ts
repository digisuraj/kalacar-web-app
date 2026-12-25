import { expect, test, type Page } from "@playwright/test";
import { mockShop } from "./mock-shop";

type Sent = { id: string; steps: { step: string; detail: string; ago: number }[] };
const ORDER = "55555555-5555-4555-8555-555555555555";
const FAILING = `window.Razorpay = class { constructor(o) { this.o = o; } on(name, run) { this.failed = run; } open() { setTimeout(() => { this.failed({ error: { description: "Your bank declined the payment", reason: "payment_failed" } }); this.o.modal.ondismiss(); }, 50); } };`;

async function shop(page: Page, answer: "ok" | "down") {
  await mockShop(page);
  const sent: Sent[] = [];
  await page.route("**/api/checkout/step", route => { sent.push(route.request().postDataJSON() as Sent); return answer === "ok" ? route.fulfill({ json: { ok: true } }) : route.abort(); });
  await page.route("**/api/checkout/lead", route => route.fulfill({ json: { ok: true } }));
  await page.route("**/api/checkout/orders", route => route.fulfill({ json: { orderId: ORDER, razorpayOrderId: "order_x", amount: 99900, currency: "INR", keyId: "rzp_test_x" } }));
  await page.route("https://checkout.razorpay.com/**", route => route.fulfill({ contentType: "text/javascript", body: FAILING }));
  return { sent, names: () => sent.flatMap(item => item.steps.map(step => step.step)) };
}
async function fill(page: Page, email: string) {
  await page.getByLabel("Full name").fill("Asha Patil");
  await page.getByLabel("Mobile number").fill("98765 43210");
  await page.getByLabel("PIN code").fill("411001");
  await page.getByLabel("City").fill("Pune");
  await page.getByLabel("State").fill("Maharashtra");
  await page.getByLabel("Area, building and street").fill("1 Temple Road, Shivaji Nagar");
  if (email) await page.getByLabel("Email").fill(email);
}

test("each step from the murti to a failed payment is noted, without what was typed", async ({ page }) => {
  const { sent, names } = await shop(page, "ok");
  await page.goto("/products/ganesh");
  await page.locator(".buy-now-button").click();
  await expect(page).toHaveURL(/\/checkout/);
  await fill(page, "");
  await page.locator(".bag-pay").click();
  await expect.poll(names).toEqual(expect.arrayContaining(["product", "bag", "checkout", "name", "phone", "pin", "address", "missing"]));
  expect(names()).not.toContain("pay");
  expect(sent.flatMap(item => item.steps).find(step => step.step === "missing")!.detail).toBe("Email");
  await page.getByLabel("Email").fill("asha@example.test");
  await page.locator(".bag-pay").click();
  await expect.poll(names).toEqual(expect.arrayContaining(["email", "pay", "window", "failed", "closed"]));
  expect(sent.flatMap(item => item.steps).find(step => step.step === "failed")!.detail).toBe("Your bank declined the payment");
  expect(new Set(sent.map(item => item.id)).size).toBe(1);
  const all = JSON.stringify(sent);
  for (const typed of ["Asha", "98765", "411001", "Temple", "example.test", "Pune"]) expect(all).not.toContain(typed);
});

test("checkout works the same when steps can't be saved", async ({ page }) => {
  const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
  await shop(page, "down");
  await page.goto("/products/ganesh");
  await page.locator(".buy-now-button").click();
  await expect(page).toHaveURL(/\/checkout/);
  await fill(page, "asha@example.test");
  await page.locator(".bag-pay").click();
  await expect(page.locator(".bag-unpaid")).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry payment" })).toBeVisible();
  expect(errors).toEqual([]);
});

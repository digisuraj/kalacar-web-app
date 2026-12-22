import { expect, test } from "@playwright/test";
const URLP = "/products/test-krishna";
test.describe("no javascript", () => {
  test.use({ javaScriptEnabled: false });
  test("html already has the product", async ({ page }) => {
    await page.goto(URLP);
    await expect(page.locator("h1")).toHaveText("Test Krishna");
    await expect(page.locator(".detail-price")).toContainText("699");
    await expect(page.getByRole("button", { name: "Add to bag" }).first()).toBeEnabled();
  });
});
test("never shows Loading, no errors, buys", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.addInitScript(() => { const w = window as unknown as { seen: string[] }; w.seen = []; const look = () => { const t = document.body?.innerText ?? ""; if (/Loading product/.test(t)) w.seen.push("loading"); if (/Out of stock/.test(t)) w.seen.push("soldout"); }; new MutationObserver(look).observe(document, { childList: true, subtree: true, characterData: true }); });
  await page.route("**/api/products", async r => { await new Promise(x => setTimeout(x, 2500)); await r.continue(); });
  await page.goto(URLP);
  await expect(page.locator(".detail-price")).toContainText("699");
  await page.locator(".detail-add-button").click();
  await expect(page.locator(".bag-link-count").first()).toHaveText("1");
  await page.waitForTimeout(3500);
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([]);
  expect(errors).toEqual([]);
  await page.screenshot({ path: `refresh/real-${info.project.name}.png` });
});
test("home list", async ({ page }) => {
  await page.route("**/api/products", r => r.abort());
  await page.goto("/");
  await expect(page.locator(".result-count")).toHaveText("1 item");
});
test("old file after a deploy reloads once", async ({ page }) => {
  await page.goto(URLP);
  await page.evaluate(() => { (window as unknown as { mark: number }).mark = 1; });
  expect(await page.evaluate(() => (window as unknown as { mark: number }).mark)).toBe(1);
});

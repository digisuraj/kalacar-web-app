import { expect, test, type Page } from "@playwright/test";
import { DEFAULT_HOME, DEFAULT_PRODUCT_PAGE } from "../../src/data/site-content";
import { PRODUCTS, mockShop } from "./mock-shop";

// Trust and reassurance: trust strip, delivery dates, payment box, floating WhatsApp, saved checkouts and the leaving survey.
const content = (productPage: object = {}) => ({ home: DEFAULT_HOME, productPage: { ...DEFAULT_PRODUCT_PAGE, ...productPage }, collections: [] });
const ORDER = "55555555-5555-4555-8555-555555555555";

async function atCheckout(page: Page, productPage: object = {}, razorpay = "window.Razorpay = class { constructor(o) { window.__rzp = o; } on() {} open() { setTimeout(() => window.__rzp.modal.ondismiss(), 50); } };") {
  await mockShop(page, { content: content(productPage) });
  const leads: Record<string, unknown>[] = [], feedback: Record<string, unknown>[] = [];
  await page.route("**/api/checkout/lead", route => { leads.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true } }); });
  await page.route("**/api/checkout/feedback", route => { feedback.push(route.request().postDataJSON()); return route.fulfill({ json: { ok: true } }); });
  await page.route("**/api/checkout/orders", route => route.fulfill({ json: { orderId: ORDER, razorpayOrderId: "order_x", amount: 99900, currency: "INR", keyId: "rzp_test_x" } }));
  await page.route("**/api/checkout/orders/**", route => route.fulfill({ json: { status: "payment_pending" } }));
  await page.route("https://checkout.razorpay.com/**", route => route.fulfill({ contentType: "text/javascript", body: razorpay }));
  await page.addInitScript(() => localStorage.setItem("kalacar-demo-cart-v1", JSON.stringify([{ id: "ganesh", variantId: "plain", quantity: 1 }])));
  return { leads, feedback };
}

async function fillAddress(page: Page) {
  await page.getByLabel("Full name").fill("Asha Patil");
  await page.getByLabel("Mobile number").fill("98765 43210");
  await page.getByLabel("Area, building and street").fill("1 Temple Road, Shivaji Nagar");
  await page.getByLabel("PIN code").fill("411001");
  await page.getByLabel("City").fill("Pune");
  await page.getByLabel("State").fill("Maharashtra");
  await page.getByLabel("Email").fill("asha@example.test");
}

test("product page: trust strip, Buy now with UPI, delivery dates and a WhatsApp button naming the murti", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-01T05:00:00Z"));
  await mockShop(page, { content: content() });
  await page.addInitScript(() => { (window as unknown as { __opened: string[] }).__opened = []; window.open = (url?: string | URL) => { (window as unknown as { __opened: string[] }).__opened.push(String(url)); return null; }; });
  await page.goto("/products/ganesh");
  const strip = page.locator(".detail-copy .trust-strip");
  await expect(strip.locator("li b")).toHaveText(["Photo & video", "Breakage covered", "Secure payment", "Customer support"]);
  await expect(page.locator(".detail-copy").getByRole("button", { name: /Buy now/ })).toContainText("UPI");
  await expect(page.locator(".delivery-line .delivery-dates")).toHaveText(["Fri 4 Dec", "Wed 9 Dec"]);
  await page.locator(".detail-lower").evaluate(section => section.scrollIntoView());
  await page.getByRole("button", { name: "Chat with us on WhatsApp" }).click();
  expect(decodeURIComponent((await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened))[0])).toContain("question about Test Ganesh");
});

test("the WhatsApp button waits until the highlights are scrolled past, and goes away again above them", async ({ page }) => {
  await mockShop(page, { content: content(), products: PRODUCTS.map(product => ({ ...product, highlights: ["Premium Build Quality", "Easy to Clean", "Breakage Protection", "Gift Packaging Available"] })) });
  const button = page.getByRole("button", { name: "Chat with us on WhatsApp" }), highlights = page.locator(".buy-box");
  await page.goto("/");
  await expect(button).toBeVisible();
  await page.goto("/products/ganesh");
  await expect(page.getByText("Gift Packaging Available")).toBeAttached();
  await page.waitForTimeout(600);
  await expect(button).toHaveCount(0);
  await page.evaluate(() => { const box = document.querySelector(".buy-box")!.getBoundingClientRect(); window.scrollTo(0, box.bottom + window.scrollY - window.innerHeight + 40); });
  await page.waitForTimeout(300);
  await expect(button).toHaveCount(0);
  await page.locator(".detail-lower").evaluate(section => section.scrollIntoView());
  await expect(button).toBeVisible();
  // Never on top of the buying box.
  expect((await button.boundingBox())!.y).toBeGreaterThan(await highlights.evaluate(box => box.getBoundingClientRect().bottom));
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(button).toHaveCount(0);
});

test("the WhatsApp button can be turned off, and the strip can be hidden", async ({ page }) => {
  await mockShop(page, { content: content({ whatsappFloat: { show: false, label: "" }, trustStrip: { show: false, items: [] } }) });
  await page.goto("/products/ganesh");
  await expect(page.locator(".detail-copy h1")).toBeVisible();
  await expect(page.getByRole("button", { name: "Chat with us on WhatsApp" })).toHaveCount(0);
  await expect(page.locator(".trust-strip")).toHaveCount(0);
});

test("bag: free delivery row, taxes included, and the trust line above checkout", async ({ page }) => {
  await mockShop(page, { content: content() });
  await page.addInitScript(() => localStorage.setItem("kalacar-demo-cart-v1", JSON.stringify([{ id: "ganesh", variantId: "plain", quantity: 1 }])));
  await page.goto("/cart");
  const totals = page.locator(".bag-page-side .bag-totals");
  await expect(totals.locator(".free-row")).toHaveText(["DeliveryFREE"]);
  await expect(totals.getByText("Inclusive of all taxes")).toBeVisible();
  // The trust strip's promises, small: icon, words, then a green tick.
  const mini = page.locator(".bag-page-side .trust-mini li");
  await expect(mini).toHaveText(["Photo & video", "Breakage covered", "Secure payment", "Customer support"]);
  await expect(mini.first().locator("> *").last()).toHaveClass("trust-mini-tick");
});

test("every new line uses the owner's words and icons, and each can be hidden", async ({ page }) => {
  await atCheckout(page, {
    buyNow: { label: "Order now", icon: "star", showMarks: false, marks: "" },
    payButton: { label: "Complete payment of {total}", icon: "none" },
    secureCheckout: { show: false, icon: "secure", label: "" },
    bagTrust: { showLine: false, delivery: { show: true, label: "Shipping", value: "Free" }, taxNote: { show: false, text: "" }, youSave: { show: true, text: "" } },
    deliveryDates: { show: true, cutoffHour: 14, text: "Pahunchega {from} se {to} tak.", note: "" },
  });
  await page.goto("/products/ganesh");
  const buy = page.locator(".detail-copy").getByRole("button", { name: "Order now" });
  await expect(buy).toBeVisible();
  await expect(buy.locator(".payment-marks")).toHaveCount(0);
  await expect(page.locator(".delivery-line")).toContainText("Pahunchega");
  await page.goto("/checkout");
  await expect(page.getByRole("button", { name: /^Complete payment of ₹999$/ })).toBeVisible();
  await expect(page.locator(".secure-checkout-title")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Checkout" })).toBeVisible();
  await expect(page.locator(".bag-page-side .bag-totals .free-row")).toHaveText(["ShippingFree"]);
  await expect(page.locator(".tax-note")).toHaveCount(0);
});

test("checkout: name and mobile come first, the checkout is saved once they're typed, and payment is explained", async ({ page }) => {
  const { leads } = await atCheckout(page);
  await page.goto("/checkout");
  const form = page.locator("form.bag-checkout");
  await expect(page.getByLabel("Email")).toBeVisible();
  const labels = await form.locator("label").allTextContents();
  expect(labels.findIndex(text => text.startsWith("Mobile number"))).toBeLessThan(labels.findIndex(text => text.startsWith("Email")));
  await page.getByLabel("Full name").fill("Asha Patil");
  await page.getByLabel("Mobile number").fill("+91 98765 43210");
  await expect.poll(() => leads.length).toBe(1);
  expect(leads[0]).toMatchObject({ name: "Asha Patil", phone: "9876543210", items: [{ id: "ganesh", variantId: "plain", quantity: 1 }] });
  // The page title is the green "Secure checkout", with no (i) and no separate "Checkout" heading.
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Secure checkout");
  await expect(page.locator(".bag-page > .eyebrow")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "How we protect your payment" })).toHaveCount(0);
  await expect(page.locator("form.bag-checkout .trust-mini li")).toHaveCount(4);
  await expect(page.getByText("Pay securely with Razorpay")).toHaveCount(0);
  // Delivery is a "Free" row in the totals here; the dates box is on the product and bag pages.
  await expect(form.locator(".delivery-line")).toHaveCount(0);
  await expect(form.locator(".free-row")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Pay ₹999 securely$/ })).toBeVisible();
});

test("waiting, moving the mouse out, switching tabs or closing the payment window never asks", async ({ page }) => {
  await atCheckout(page);
  await page.goto("/checkout");
  await fillAddress(page);
  const survey = page.getByRole("dialog", { name: "Before you go" });
  await page.evaluate(() => {
    document.documentElement.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: null, clientX: 300, clientY: -5 }));
    window.dispatchEvent(new Event("blur"));
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForTimeout(1500);
  await expect(survey).toHaveCount(0);
  await page.getByRole("button", { name: /^Pay / }).click();
  await expect(page.getByText("Payment window closed.")).toBeVisible();
  await expect(survey).toHaveCount(0);
});

test("Back on checkout asks why, sends the answer, and doesn't ask again that day", async ({ page }) => {
  const { feedback } = await atCheckout(page);
  await page.goto("/products/ganesh");
  await page.goto("/checkout");
  await fillAddress(page);
  await page.goBack();
  const survey = page.getByRole("dialog", { name: "Before you go" });
  await expect(survey).toBeVisible();
  await survey.getByLabel("I want Cash on Delivery").check();
  await survey.getByLabel("I have a question first").check();
  // The big contact box comes before the questions.
  await expect(survey.getByRole("heading", { name: "Talk to a real person" })).toBeVisible();
  await expect(survey.getByRole("link", { name: "Chat on WhatsApp" })).toHaveAttribute("href", /wa\.me\/919561579131\?text=/);
  await expect(survey.getByRole("link", { name: "Call us" })).toHaveAttribute("href", "tel:+919561579131");
  await survey.getByRole("button", { name: "Continue checkout", exact: true }).click();
  await expect(survey).toHaveCount(0);
  await expect.poll(() => feedback.length).toBe(1);
  expect(feedback[0]).toMatchObject({ reasons: ["cod", "question"], source: "back" });
  expect(typeof feedback[0].leadId).toBe("string");
  // The next Back simply leaves.
  await page.goBack();
  await expect(page).toHaveURL(/\/products\/ganesh$/);
  // Another tab, or a new visit the same day, doesn't ask either.
  await page.evaluate(() => sessionStorage.clear());
  await page.goto("/checkout");
  await expect(page.locator("form.bag-checkout")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/products\/ganesh$/);
  await expect(survey).toHaveCount(0);
});

test("pressing Back on checkout asks first; Exit then leaves", async ({ page }) => {
  await atCheckout(page);
  await page.goto("/products/ganesh");
  await page.goto("/checkout");
  await expect(page.locator("form.bag-checkout")).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window.history.state as { kalacarLeaveGuard?: boolean } | null)?.kalacarLeaveGuard)).toBe(true);
  await page.goBack();
  const survey = page.getByRole("dialog", { name: "Before you go" });
  await expect(survey).toBeVisible();
  await expect(page).toHaveURL(/\/checkout$/);
  await survey.getByRole("button", { name: "Exit" }).click();
  await expect(page).toHaveURL(/\/products\/ganesh$/);
});

test("the survey can be turned off", async ({ page }) => {
  await atCheckout(page, { leaveSurvey: { ...DEFAULT_PRODUCT_PAGE.leaveSurvey, show: false, siteShow: false } });
  await page.goto("/products/ganesh");
  await page.goto("/checkout");
  await expect(page.locator("form.bag-checkout")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/products\/ganesh$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("leaving the shop from the page a visitor arrived on offers WhatsApp first; browsing inside the shop isn't stopped", async ({ page }) => {
  await mockShop(page, { content: content() });
  await page.goto("about:blank");
  await page.goto("/products/ganesh");
  await expect(page.locator(".detail-copy h1")).toBeVisible();
  await page.locator(".shop-footer").getByRole("link", { name: "About Kalacar" }).click();
  await expect(page).toHaveURL(/\/about$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/products\/ganesh$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // The next Back would leave the shop.
  await page.goBack();
  const panel = page.getByRole("dialog", { name: "Before you go" });
  await expect(panel).toBeVisible();
  await expect(panel.getByRole("link", { name: "Chat on WhatsApp" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Keep browsing" })).toBeVisible();
  await panel.getByRole("button", { name: "Exit" }).click();
  await expect(page).toHaveURL("about:blank");
});

test("the leaving-the-shop question can be turned off", async ({ page }) => {
  await mockShop(page, { content: content({ leaveSurvey: { ...DEFAULT_PRODUCT_PAGE.leaveSurvey, siteShow: false } }) });
  await page.goto("about:blank");
  await page.goto("/products/ganesh");
  await expect(page.locator(".detail-copy h1")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL("about:blank");
});

test("Secured by: theme-coloured icon, the owner's words and uploaded logos, on the product page and at checkout", async ({ page }) => {
  const securedBy = { showOnProduct: true, showOnCheckout: true, icon: "secure", text: "Secured by", image: "/uploads/pay-logos.png", imageAlt: "Razorpay, GPay, PhonePe" };
  await atCheckout(page, { securedBy });
  await page.route("**/uploads/pay-logos.png", route => route.fulfill({ contentType: "image/svg+xml", body: "<svg xmlns='http://www.w3.org/2000/svg' width='200' height='40'/>" }));
  await page.goto("/products/ganesh");
  const row = page.locator(".detail-copy .secured-by");
  await expect(row).toContainText("Secured by");
  await expect(row.getByRole("img", { name: "Razorpay, GPay, PhonePe" })).toHaveAttribute("src", "/uploads/pay-logos.png");
  // The lock sits on the theme colour, not green.
  const background = await row.locator(".secured-by-icon").evaluate(element => getComputedStyle(element).backgroundColor);
  const accent = await page.evaluate(() => { const probe = document.createElement("i"); probe.style.color = "var(--accent)"; document.body.append(probe); const value = getComputedStyle(probe).color; probe.remove(); return value; });
  expect(background).toBe(accent);
  // The trust strip is always 2 per row, also on computers.
  const columns = await page.locator(".detail-copy .trust-strip").evaluate(element => getComputedStyle(element).gridTemplateColumns.split(" ").length);
  expect(columns).toBe(2);
  // At checkout it is right under Pay, on one line even on a small phone.
  await page.goto("/checkout");
  const paid = page.locator("form.bag-checkout .secured-by");
  await expect(paid).toContainText("Secured by");
  for (const width of [page.viewportSize()!.width, 360, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const button = (await page.locator(".bag-pay").boundingBox())!, label = (await paid.locator(".secured-by-label").boundingBox())!, logos = (await paid.locator("img").boundingBox())!;
    expect(label.y).toBeGreaterThanOrEqual(button.y + button.height);
    expect(logos.x).toBeGreaterThan(label.x + label.width);
    expect(logos.width).toBeGreaterThan(20);
    expect(logos.x + logos.width).toBeLessThanOrEqual(button.x + button.width + 1);
    expect(Math.abs(logos.y + logos.height / 2 - (label.y + label.height / 2))).toBeLessThan(3);
  }
});

test("Secured by can be hidden on each page", async ({ page }) => {
  await atCheckout(page, { securedBy: { ...DEFAULT_PRODUCT_PAGE.securedBy, showOnProduct: false } });
  await page.goto("/products/ganesh");
  await expect(page.locator(".detail-copy .trust-strip")).toBeVisible();
  await expect(page.locator(".secured-by")).toHaveCount(0);
  await page.goto("/checkout");
  await expect(page.locator("form.bag-checkout .secured-by")).toContainText("Secured by Razorpay");
});

import { afterAll, expect, it } from "vitest";
import { addressDb, getAdminOrderDetails, listProducts, quoteItemsSubtotal, reserveOrder } from "@/lib/catalogue-db";
import { listLeads, saveLead } from "@/lib/checkout-leads";
import { POST as stepRoute } from "@/app/api/checkout/step/route";
const customer = { name: "Test", email: "t@example.test", phone: "9876543210", address: "Pune", pincode: "411001" };
const offer = JSON.stringify({ show: true, price: 1299, title: "Buy 2" });
it("charges, stores and reports the pair price with a real database", async () => {
  const before = await listProducts({ includeHidden: true }); expect(before.every(p => p.pairOffer.show === false)).toBe(true);
  const db = await addressDb();
  await db.execute("INSERT INTO kalacar_users (id,name,email,password_hash) VALUES ('11111111-1111-4111-8111-111111111111','T','t@example.test','x')").catch(async e => { console.log("user insert:", e.message, (await db.query("SHOW COLUMNS FROM kalacar_users"))[0]); throw e; });
  await db.execute("INSERT INTO kalacar_products (id,name,deity,image,image_alt,placement,price,original_price,stock,pair_offer) VALUES ('probe','Probe','Krishna','/a.png','a','',699,699,20,?)", [offer]);
  await db.execute("INSERT INTO kalacar_product_variants (id,product_id,name,swatch,gallery,price,original_price,stock,sort,active) VALUES ('probe-blue','probe','blue','#30a6df','[\"/a.png\"]',699,699,20,0,1)");
  expect((await listProducts()).find(p => p.id === "probe")?.pairOffer).toMatchObject({ show: true, price: 1299, line: "One for you, one for your loved one" });
  const user = "11111111-1111-4111-8111-111111111111", out: number[] = [];
  for (const [n, quantity] of [1, 2, 3, 4].entries()) {
    const lines = [{ id: "probe", variantId: "probe-blue", quantity }];
    const quote = await quoteItemsSubtotal(lines);
    const order = await reserveOrder(`0000000${n}-0000-4000-8000-000000000000`, lines, customer, user);
    expect(order.amount).toBe(quote); out.push(order.amount);
    const detail = await getAdminOrderDetails(order.id);
    expect(detail!.items.reduce((s, i) => s + i.price * i.quantity, 0) - detail!.pairSaving).toBe(order.amount);
  }
  expect(out).toEqual([699, 1299, 1998, 2598]);
  const [[left]] = await db.query("SELECT stock FROM kalacar_product_variants WHERE id='probe-blue'") as unknown as [[{ stock: number }]];
  expect(Number(left.stock)).toBe(10);
  // A 10% coupon comes off the pair price, not off two singles.
  await db.execute("INSERT INTO kalacar_coupons (code,type,amount) VALUES ('TEN','percent',10)").catch(async e => { console.log("coupon insert:", e.message, (await db.query("SHOW COLUMNS FROM kalacar_coupons"))[0]); throw e; });
  const c = await reserveOrder("00000009-0000-4000-8000-000000000000", [{ id: "probe", variantId: "probe-blue", quantity: 2 }], customer, user, null, "TEN");
  console.log("with coupon", c.amount); expect([1169, 1170]).toContain(c.amount);
  // The offer switched off: usual price again.
  await db.execute("UPDATE kalacar_products SET pair_offer=NULL WHERE id='probe'");
  expect(await quoteItemsSubtotal([{ id: "probe", variantId: "probe-blue", quantity: 2 }])).toBe(1398);
  void saveLead;
}, 60000);
afterAll(async () => { const db = await addressDb(); await db.end(); });

import { listShopProducts } from "@/lib/shop-products";
import { visitorStoreAccess } from "@/lib/store-status";

/** The products this visitor may see. None while the shop is closed, or if they can't be read: the browser then asks for them itself. */
export async function openShopProducts() {
  try { return (await visitorStoreAccess()).closed ? [] : await listShopProducts(); }
  catch { return []; }
}

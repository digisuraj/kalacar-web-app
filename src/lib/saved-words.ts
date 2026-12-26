import type { Pool, RowDataPacket } from "mysql2/promise";

/**
 * Corrections the owner asked for on 27 Dec 2026 to words he had saved in the dashboard. They run once; what stood there
 * before is kept in the marker, and only these exact words change, so anything edited since is left alone.
 */
const MARKER = "words_fixed_2026_12_27";
const HIGHLIGHTS: Record<string, string> = { "Breakage Protection": "Painted by Hand", "Gift Packaging Available": "Perfect for Loved Ones" };

/** The two new lines take the places of the old ones; a line that is already there isn't added twice. */
export function fixHighlights(list: string[]) {
  return list.map(line => HIGHLIGHTS[line.trim()] ?? line).filter((line, index, all) => all.indexOf(line) === index);
}

const gap = String.raw`(?:\s|&nbsp;)+`;
const sentence = (words: string) => new RegExp(`(?:\\s|&nbsp;)*${words.split(" ").join(gap)}\\.?`, "gi");
const WRONG = [sentence("Delivery Charges Will be visible on Cart Page for Exceptional Cases"), sentence("If you add gift-ready packaging at checkout, it is gift wrapped as well")];
/** Shipping page: no extra delivery charge and no gift packaging are offered. */
export const fixShipping = (html: string) => WRONG.reduce((text, wrong) => text.replace(wrong, ""), html).replace(/<p>(?:\s|&nbsp;)*<\/p>/g, "");

export const fixHome = (json: string) => json.replaceAll("our Brother studio", "our sister studio").replaceAll("for your Desk,Car, Devghar", "for your desk, car, Devghar");

const asText = (value: unknown) => typeof value === "string" ? value : JSON.stringify(value);

export async function fixSavedWords(db: Pool) {
  const [done] = await db.query<RowDataPacket[]>("SELECT name FROM kalacar_settings WHERE name=?", [MARKER]);
  if (done.length) return;
  const before: Record<string, unknown> = {};
  const [products] = await db.query<(RowDataPacket & { id: string; highlights: unknown })[]>("SELECT id,highlights FROM kalacar_products WHERE highlights IS NOT NULL");
  for (const { id, highlights } of products) {
    const list = JSON.parse(asText(highlights)) as unknown;
    if (!Array.isArray(list) || !list.every(line => typeof line === "string")) continue;
    const next = fixHighlights(list);
    if (JSON.stringify(next) === JSON.stringify(list)) continue;
    before[`highlights:${id}`] = list;
    await db.execute("UPDATE kalacar_products SET highlights=? WHERE id=?", [JSON.stringify(next), id]);
  }
  const [pages] = await db.query<(RowDataPacket & { content: string })[]>("SELECT content FROM kalacar_pages WHERE slug='shipping'");
  if (pages.length && fixShipping(pages[0].content) !== pages[0].content) {
    before.shipping = pages[0].content;
    await db.execute("UPDATE kalacar_pages SET content=? WHERE slug='shipping'", [fixShipping(pages[0].content)]);
  }
  const [homes] = await db.query<(RowDataPacket & { value: unknown })[]>("SELECT value FROM kalacar_settings WHERE name='home_page'");
  if (homes.length) {
    const saved = asText(homes[0].value), next = fixHome(saved);
    if (next !== saved) { before.home = JSON.parse(saved); await db.execute("UPDATE kalacar_settings SET value=? WHERE name='home_page'", [next]); }
  }
  await db.execute("INSERT IGNORE INTO kalacar_settings (name,value) VALUES (?,?)", [MARKER, JSON.stringify(before)]);
}

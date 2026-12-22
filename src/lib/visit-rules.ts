// Which ad a visit came from. Shared by the shop pages and the API, so both read a link the same way.
// (Files and addresses avoid the word "ad": ad blockers stop requests that contain it.)

/** The steps a visitor takes, in order. "whatsapp" is a tap on any WhatsApp link. Paid orders are counted from the orders themselves. */
export const VISIT_STEPS = ["visit", "product", "bag", "checkout", "whatsapp"] as const;
export type VisitStep = (typeof VISIT_STEPS)[number];
export type Arrival = { code: string; campaign: string };

/** Someone who came from Instagram or Facebook on a link without an ad name. */
export const UNNAMED_META = "instagram-or-facebook";
const MAX = 60;

/** "Krishna Reel 1" and "krishna-reel-1" are the same ad. Hindi and Marathi names are kept. */
export function visitCode(value: unknown) {
  if (typeof value !== "string" || value.includes("{{")) return ""; // Meta leaves {{ad.name}} unfilled in previews
  return [...value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-+/, "")].slice(0, MAX).join("").replace(/-+$/, "");
}

/** The ad named in a shop link, or null. ?ad= wins, then utm_content (the ad), then utm_campaign. */
export function readArrival(search: string): Arrival | null {
  const params = new URLSearchParams(search);
  const campaign = visitCode(params.get("utm_campaign"));
  const code = visitCode(params.get("ad")) || visitCode(params.get("utm_content")) || campaign;
  if (code) return { code, campaign };
  return params.has("fbclid") ? { code: UNNAMED_META, campaign: "" } : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const obj = (value: unknown) => (value && typeof value === "object" && !Array.isArray(value) ? value : {}) as Record<string, unknown>;

export function parseVisit(body: unknown): { id: string; code: string; campaign: string; step: VisitStep } | null {
  const input = obj(body), code = visitCode(input.code);
  if (typeof input.id !== "string" || !UUID.test(input.id) || !code || !VISIT_STEPS.includes(input.step as VisitStep)) return null;
  return { id: input.id.toLowerCase(), code, campaign: visitCode(input.campaign), step: input.step as VisitStep };
}

/** Link checkers and search robots open pages too, but aren't shoppers. */
export const isRobot = (userAgent: string | null) => !userAgent || /bot\b|crawl|spider|facebookexternalhit|meta-external|headless|lighthouse|preview/i.test(userAgent);

export type CampaignEdit = { name?: string; campaign?: string; path?: string; spend?: number | null; hidden?: boolean };
const text = (value: unknown, max: number) => typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";

/** Checks what the owner typed for an ad. Only the fields sent are changed. */
export function parseCampaign(body: unknown): { error: string } | { value: CampaignEdit } {
  const input = obj(body), value: CampaignEdit = {};
  if ("name" in input) { value.name = text(input.name, 80); if (!visitCode(value.name)) return { error: "Give the ad a name, like “Krishna reel 1”." }; }
  if ("campaign" in input) value.campaign = text(input.campaign, 80);
  if ("path" in input) {
    if (typeof input.path !== "string" || !/^\/(?:products\/[\w-]{1,80})?$/.test(input.path)) return { error: "Choose the page the ad opens." };
    value.path = input.path;
  }
  if ("spend" in input) {
    if (input.spend !== null && (!Number.isSafeInteger(input.spend) || Number(input.spend) < 0 || Number(input.spend) > 100_000_000)) return { error: "Type the money spent as whole rupees." };
    value.spend = input.spend as number | null;
  }
  if ("hidden" in input) value.hidden = input.hidden === true;
  return Object.keys(value).length ? { value } : { error: "Nothing to save." };
}

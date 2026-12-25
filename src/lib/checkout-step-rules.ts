// The small steps of a visit, from seeing a murti to paying, so the owner can see where people stop.
// Shared by the shop pages and the API. Only which step was reached is kept, never what was typed.

/** Steps in the order people take them. The boxes of the form (name to email) can be filled in any order. */
export const FUNNEL = ["product", "bag", "checkout", "name", "phone", "pin", "address", "email", "pay", "window", "paid"] as const;
const FORM_STEPS = new Set<string>(["name", "phone", "pin", "address", "email"]);
/** Things that happen on the way. "missing": Pay was pressed with a box empty. "closed": the payment window was closed. */
export const EVENTS = ["missing", "error", "failed", "closed", "retry", "coupon", "location", "signin", "whatsapp", "back"] as const;
export type JourneyStep = (typeof FUNNEL)[number] | (typeof EVENTS)[number];
const KNOWN = new Set<string>([...FUNNEL, ...EVENTS]);
/** Steps that can carry a short reason: a box's name, a coupon code, or a message the shop or Razorpay showed. */
const WITH_DETAIL = new Set<string>(["missing", "error", "failed", "coupon"]);

export type StepInput = { step: JourneyStep; detail: string; secondsAgo: number };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Shortens a message and takes out anything that looks like an email address or a phone, card or account number. */
export const cleanDetail = (value: unknown) => typeof value !== "string" ? "" : value.replace(/\S+@\S+/g, "…").replace(/\+?\d(?:[ -]?\d){5,}/g, "…").replace(/\s+/g, " ").trim().slice(0, 160);

export function parseSteps(body: unknown): { id: string; steps: StepInput[] } | null {
  const input = (body && typeof body === "object" ? body : {}) as { id?: unknown; steps?: unknown };
  if (typeof input.id !== "string" || !UUID.test(input.id) || !Array.isArray(input.steps)) return null;
  const steps = input.steps.slice(0, 25).flatMap((item): StepInput[] => {
    const { step, detail, ago } = (item && typeof item === "object" ? item : {}) as { step?: unknown; detail?: unknown; ago?: unknown };
    if (typeof step !== "string" || !KNOWN.has(step)) return [];
    const seconds = Math.round(Number(ago) / 1000);
    return [{ step: step as JourneyStep, detail: WITH_DETAIL.has(step) ? cleanDetail(detail) : "", secondsAgo: Number.isFinite(seconds) ? Math.min(Math.max(seconds, 0), 3600) : 0 }];
  });
  return steps.length ? { id: input.id.toLowerCase(), steps } : null;
}

/** Where the shop was opened. Instagram and Facebook open links in a browser of their own. */
export function openedIn(userAgent: string | null): { app: string; device: string } {
  const ua = userAgent ?? "";
  const app = /Instagram/i.test(ua) ? "Instagram" : /FBAN|FBAV|FB_IAB/i.test(ua) ? "Facebook" : /WhatsApp/i.test(ua) ? "WhatsApp"
    : /EdgA?\/|EdgiOS/i.test(ua) ? "Edge" : /SamsungBrowser/i.test(ua) ? "Samsung browser" : /OPR\/|Opera/i.test(ua) ? "Opera" : /Firefox|FxiOS/i.test(ua) ? "Firefox"
    : /; wv\)/i.test(ua) ? "Another app" : /Chrome|CriOS/i.test(ua) ? "Chrome" : /Safari/i.test(ua) ? "Safari" : "Other";
  return { app, device: /iPhone|iPad|iPod/i.test(ua) ? "iPhone" : /Android/i.test(ua) ? "Android" : "Computer" };
}

export type StepRow = { id: string; step: string; detail: string; app: string; device: string; at: Date };
export type Journey = { id: string; app: string; device: string; startedAt: string; lastAt: string; steps: { step: string; detail: string; at: string }[]; reached: string[]; stoppedAt: string };

/**
 * The steps a visit truly reached. Later milestones imply the earlier ones (Buy now on the home page skips the product
 * page), and pressing Pay means the form was complete. Boxes are otherwise counted only if they were filled.
 */
export function reachedSteps(steps: Iterable<string>, paid = false): string[] {
  const has = new Set(steps);
  if (paid) has.add("paid");
  const milestones = FUNNEL.filter(step => !FORM_STEPS.has(step));
  const last = milestones.findLastIndex(step => has.has(step));
  const form = FUNNEL.some(step => FORM_STEPS.has(step) && has.has(step));
  const upTo = Math.max(last, form ? milestones.indexOf("checkout") : -1);
  const pay = upTo >= milestones.indexOf("pay");
  return FUNNEL.filter(step => FORM_STEPS.has(step) ? pay || has.has(step) : milestones.indexOf(step) <= upTo);
}

/** The first step not reached: where the visit stopped. "" when it was paid. */
export const stoppedStep = (reached: string[]) => reached.includes("paid") ? "" : FUNNEL.find((step, index) => !reached.includes(step) && index > 0) ?? "";

/** Rows (oldest first) grouped by visit. A step noted more than once in a row is kept once. */
export function groupJourneys(rows: StepRow[], paidIds: Set<string>): Journey[] {
  const visits = new Map<string, StepRow[]>();
  for (const row of rows) { const list = visits.get(row.id); if (list) list.push(row); else visits.set(row.id, [row]); }
  return [...visits].map(([id, all]) => {
    const seen = new Set<string>();
    const steps = all.filter(row => { if (!(FUNNEL as readonly string[]).includes(row.step) || row.step === "pay") return true; if (seen.has(row.step)) return false; seen.add(row.step); return true; });
    const reached = reachedSteps(steps.map(row => row.step), paidIds.has(id)), last = all[all.length - 1]!;
    return { id, app: last.app, device: last.device, startedAt: all[0]!.at.toISOString(), lastAt: last.at.toISOString(), steps: steps.slice(-60).map(row => ({ step: row.step, detail: row.detail, at: row.at.toISOString() })), reached, stoppedAt: stoppedStep(reached) };
  });
}

export type StepSummary = { counts: { step: string; people: number }[]; apps: { app: string; checkout: number; pay: number; paid: number }[]; problems: { kind: string; text: string; people: number }[] };

/**
 * How many people reached each step, how each app compares, and what went wrong.
 * `visitors` is everyone who came as far as the murti's page or beyond; most of them go no further, so their rows aren't read one by one.
 */
export function summarise(journeys: Journey[], visitors: number): StepSummary {
  const apps = new Map<string, { app: string; checkout: number; pay: number; paid: number }>(), problems = new Map<string, { kind: string; text: string; people: number }>();
  for (const visit of journeys) {
    if (!visit.reached.includes("checkout")) continue;
    const app = apps.get(visit.app) ?? { app: visit.app, checkout: 0, pay: 0, paid: 0 };
    app.checkout++; if (visit.reached.includes("pay")) app.pay++; if (visit.reached.includes("paid")) app.paid++;
    apps.set(visit.app, app);
    const counted = new Set<string>();
    for (const { step, detail } of visit.steps) {
      if (!["missing", "error", "failed", "closed"].includes(step)) continue;
      const key = `${step}|${detail}`;
      if (counted.has(key)) continue; // one person counts once for each problem
      counted.add(key);
      const problem = problems.get(key) ?? { kind: step, text: detail, people: 0 };
      problem.people++; problems.set(key, problem);
    }
  }
  return {
    counts: FUNNEL.map(step => ({ step, people: step === "product" ? visitors : journeys.filter(visit => visit.reached.includes(step)).length })),
    apps: [...apps.values()].sort((a, b) => b.checkout - a.checkout),
    problems: [...problems.values()].sort((a, b) => b.people - a.people).slice(0, 12),
  };
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;
export type Range = { fromSeconds: number; toSeconds: number };

/**
 * Whole days in India, as seconds before now, so the database's own clock and time zone don't matter.
 * Without dates: the last 30 days. null if the dates make no sense.
 */
export function readRange(from: string | null, to: string | null, now = Date.now()): Range | null {
  if (!from && !to) return { fromSeconds: 30 * 86_400, toSeconds: -60 };
  if (!from || !to || !DAY.test(from) || !DAY.test(to)) return null;
  const start = Date.parse(`${from}T00:00:00+05:30`), end = Date.parse(`${to}T00:00:00+05:30`) + DAY_MS;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) return null;
  return { fromSeconds: Math.ceil((now - start) / 1000), toSeconds: Math.floor((now - end) / 1000) };
}

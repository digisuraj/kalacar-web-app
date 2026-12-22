import { readArrival, UNNAMED_META, type VisitStep } from "@/lib/visit-rules";

// Remembers in this browser which ad the shopper came from, and tells the shop how far they got.
// Only a random number and the ad's name are kept: nothing about the person. Never gets in the way of shopping.
const KEY = "kalacar.visit.v1";
/** An order counts for the ad clicked last, up to 7 days before. Meta's usual window is the same. */
const WINDOW_MS = 7 * 86_400_000;
type Saved = { id: string; code: string; campaign: string; at: number; steps: VisitStep[] };

let current: Saved | null = null;
let arrived = false;

const save = (next: Saved) => { current = next; try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage is blocked: remember it for this page only */ } };
function load(): Saved | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as Saved | null;
    if (saved && typeof saved.id === "string" && typeof saved.code === "string" && Array.isArray(saved.steps)) current = saved;
  } catch { /* keep what this page knows */ }
  return current && Date.now() - current.at < WINDOW_MS ? current : null;
}

function report(visit: Saved, step: VisitStep) {
  if (visit.steps.includes(step)) return;
  save({ ...visit, steps: [...visit.steps, step] });
  void fetch("/api/visit", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: visit.id, code: visit.code, campaign: visit.campaign, step }) }).catch(() => undefined);
}

/** Reads the ad from the address the shopper arrived on, once per page load. */
export function noteArrival() {
  if (arrived) return;
  arrived = true;
  const arrival = readArrival(window.location.search), known = load();
  if (!arrival) return;
  // A plain Instagram link (such as the bio) doesn't take the credit from an ad clicked earlier.
  if (known && (arrival.code === known.code || arrival.code === UNNAMED_META)) { if (arrival.code === known.code) save({ ...known, at: Date.now() }); return; }
  report({ id: crypto.randomUUID(), ...arrival, at: Date.now(), steps: [] }, "visit");
}

export function noteStep(step: VisitStep) {
  try { noteArrival(); const visit = load(); if (visit) report(visit, step); } catch { /* counting must never break the shop */ }
}

/** Sent with an order, so a sale is credited to its ad. */
export function orderVisit() {
  try { noteArrival(); const visit = load(); return visit ? { id: visit.id, code: visit.code } : undefined; } catch { return undefined; }
}

import type { JourneyStep } from "@/lib/checkout-step-rules";

// Notes how far this visit has got, for the owner's Checkouts page: a random number and the steps taken,
// never what was typed. Steps are sent together a moment later, so shopping never waits for them.
const ID_KEY = "kalacar.checkout-lead"; // the same number the saved checkout uses, so the two can be matched
const REPEATS = new Set<JourneyStep>(["pay", "missing", "error", "failed", "closed", "retry", "coupon"]);
const MOST_PER_PAGE = 80;

let memoryId = "", listening = false, sent = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const queue: { step: JourneyStep; detail: string; at: number }[] = [];
let noted = new Set<string>();

/** One number per visit, kept for this tab until an order is paid. */
export function journeyId() {
  try {
    const saved = sessionStorage.getItem(ID_KEY);
    if (saved) return saved;
    const id = memoryId || crypto.randomUUID();
    sessionStorage.setItem(ID_KEY, id);
    return memoryId = id;
  } catch { return memoryId ||= crypto.randomUUID(); }
}

function flush() {
  clearTimeout(timer); timer = undefined;
  if (!queue.length) return;
  const steps = queue.splice(0, 25), now = Date.now();
  const body = JSON.stringify({ id: journeyId(), steps: steps.map(({ step, detail, at }) => ({ step, detail, ago: now - at })) });
  // keepalive: still sent if the page is being left.
  void fetch("/api/checkout/step", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body }).catch(() => undefined);
  if (queue.length) flush();
}

export function noteJourney(step: JourneyStep, detail = "") {
  try {
    const key = REPEATS.has(step) ? "" : `${journeyId()}|${step}`;
    if ((key && noted.has(key)) || sent >= MOST_PER_PAGE) return;
    if (key) noted.add(key);
    sent++;
    // Names the moment in a Clarity recording, so the owner can pick out visits such as "failed". Only the step, never its detail.
    (window as { clarity?: (...args: unknown[]) => void }).clarity?.("event", `checkout_${step}`);
    queue.push({ step, detail, at: Date.now() });
    if (!listening) {
      listening = true;
      window.addEventListener("pagehide", () => { try { flush(); } catch { /* fine */ } });
      document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") try { flush(); } catch { /* fine */ } });
    }
    timer ??= setTimeout(() => { try { flush(); } catch { /* fine */ } }, 1500);
  } catch { /* counting must never break the shop */ }
}

/** After a paid order: sends what is left and starts a new visit. */
export function endJourney() {
  try { flush(); } catch { /* fine */ }
  try { sessionStorage.removeItem(ID_KEY); } catch { /* fine */ }
  memoryId = ""; noted = new Set();
}

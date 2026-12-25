import { describe, expect, it } from "vitest";
import { cleanDetail, groupJourneys, openedIn, parseSteps, reachedSteps, readRange, stoppedStep, summarise, type StepRow } from "@/lib/checkout-step-rules";

const A = "11111111-1111-4111-8111-111111111111", B = "22222222-2222-4222-8222-222222222222";
const row = (id: string, step: string, minute: number, detail = "", app = "Instagram"): StepRow => ({ id, step, detail, app, device: "Android", at: new Date(Date.UTC(2026, 11, 25, 10, minute)) });

describe("checkout steps", () => {
  it("accepts known steps only and never keeps personal details", () => {
    expect(parseSteps({ id: A, steps: [{ step: "name", detail: "Asha", ago: 2400 }, { step: "hack" }, { step: "failed", detail: "Call 98765 43210 or asha@example.test", ago: -5 }] })).toEqual({ id: A, steps: [{ step: "name", detail: "", secondsAgo: 2 }, { step: "failed", detail: "Call … or …", secondsAgo: 0 }] });
    for (const bad of [null, {}, { id: "1", steps: [{ step: "name" }] }, { id: A, steps: [] }, { id: A, steps: "x" }]) expect(parseSteps(bad)).toBeNull();
    expect(cleanDetail("x".repeat(500))).toHaveLength(160);
  });
  it("tells Instagram's own browser from Chrome and Safari", () => {
    expect(openedIn("Mozilla/5.0 (Linux; Android 15; wv) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36 Instagram 400.0")).toEqual({ app: "Instagram", device: "Android" });
    expect(openedIn("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 [FBAN/FBIOS;FBAV/500.0]")).toEqual({ app: "Facebook", device: "iPhone" });
    expect(openedIn("Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36")).toEqual({ app: "Chrome", device: "Android" });
    expect(openedIn("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Version/19.0 Mobile Safari/604.1")).toEqual({ app: "Safari", device: "iPhone" });
    expect(openedIn(null)).toEqual({ app: "Other", device: "Computer" });
  });
  it("works out how far a visit got and where it stopped", () => {
    expect(reachedSteps(["checkout", "name", "phone"])).toEqual(["product", "bag", "checkout", "name", "phone"]);
    expect(stoppedStep(reachedSteps(["checkout", "name", "phone"]))).toBe("pin");
    expect(stoppedStep(reachedSteps(["product"]))).toBe("bag");
    expect(stoppedStep(reachedSteps(["checkout", "email"]))).toBe("name");
    expect(stoppedStep(reachedSteps(["pay", "window", "failed"]))).toBe("paid");
    expect(stoppedStep(reachedSteps(["window"], true))).toBe("");
  });
  it("adds up people, apps and problems", () => {
    const rows = [row(A, "product", 0), row(A, "checkout", 1), row(A, "checkout", 2), row(A, "missing", 3, "Email"), row(A, "missing", 4, "Email"), row(A, "pay", 5), row(A, "failed", 6, "Declined by the bank"), row(B, "checkout", 7, "", "Chrome"), row(B, "pay", 8, "", "Chrome")];
    const visits = groupJourneys(rows, new Set([B]));
    expect(visits[0]!.steps.filter(step => step.step === "checkout")).toHaveLength(1);
    const total = summarise(visits, 40);
    expect(Object.fromEntries(total.counts.map(count => [count.step, count.people]))).toMatchObject({ product: 40, checkout: 2, email: 2, pay: 2, window: 1, paid: 1 });
    expect(total.apps).toEqual([{ app: "Instagram", checkout: 1, pay: 1, paid: 0 }, { app: "Chrome", checkout: 1, pay: 1, paid: 1 }]);
    expect(total.problems).toEqual([{ kind: "missing", text: "Email", people: 1 }, { kind: "failed", text: "Declined by the bank", people: 1 }]);
  });
  it("reads whole days in India, both ends included", () => {
    const now = Date.parse("2026-12-25T10:00:00+05:30");
    expect(readRange("2026-12-25", "2026-12-25", now)).toEqual({ fromSeconds: 36_000, toSeconds: -50_400 });
    expect(readRange("2026-12-23", "2026-12-24", now)).toEqual({ fromSeconds: 208_800, toSeconds: 36_000 });
    expect(readRange(null, null, now)).toEqual({ fromSeconds: 2_592_000, toSeconds: -60 });
    for (const [from, to] of [["2026-12-25", "2026-12-24"], ["2026-12-25", null], ["25/12/2026", "2026-12-25"], ["2026-13-45", "2026-12-25"]] as const) expect(readRange(from, to, now)).toBeNull();
  });
});

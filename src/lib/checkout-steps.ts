import type { RowDataPacket } from "mysql2/promise";
import { addressDb } from "@/lib/catalogue-db";
import { FUNNEL, groupJourneys, summarise, type Range, type StepInput, type StepRow } from "@/lib/checkout-step-rules";

/** Two years, so the owner can look back at last year. */
const KEEP_DAYS = 730;
let lastTidy = 0;

export async function saveSteps(id: string, steps: StepInput[], app: string, device: string) {
  const db = await addressDb();
  await db.query(`INSERT INTO kalacar_checkout_steps (visit_id,step,detail,app,device,noted_at) VALUES ${steps.map(() => "(?,?,?,?,?,CURRENT_TIMESTAMP - INTERVAL ? SECOND)").join(",")}`,
    steps.flatMap(item => [id, item.step, item.detail, app, device, item.secondsAgo]));
  if (Date.now() - lastTidy > 86_400_000) {
    lastTidy = Date.now();
    await db.query(`DELETE FROM kalacar_checkout_steps WHERE noted_at < NOW() - INTERVAL ${KEEP_DAYS} DAY LIMIT 20000`).catch(() => undefined);
  }
}

const FURTHER = FUNNEL.filter(step => step !== "product");
const IN_RANGE = "noted_at >= NOW() - INTERVAL ? SECOND AND noted_at < NOW() - INTERVAL ? SECOND";
const marks = (list: readonly string[]) => list.map(() => "?").join(",");

/** For the owner: the totals for the chosen days, and the steps of each visit that opened checkout. */
export async function listSteps({ fromSeconds, toSeconds }: Range, paidIds: Set<string>) {
  const db = await addressDb(), range = [fromSeconds, toSeconds];
  const [[total]] = await db.query<(RowDataPacket & { visitors: number })[]>(`SELECT COUNT(DISTINCT visit_id) AS visitors FROM kalacar_checkout_steps WHERE ${IN_RANGE} AND step IN (${marks(FUNNEL)})`, [...range, ...FUNNEL]);
  const [[first]] = await db.query<(RowDataPacket & { since: Date | null })[]>("SELECT MIN(noted_at) AS since FROM kalacar_checkout_steps");
  const [rows] = await db.query<(RowDataPacket & Omit<StepRow, "at"> & { notedAt: Date })[]>(`SELECT s.visit_id AS id,s.step,s.detail,s.app,s.device,s.noted_at AS notedAt FROM kalacar_checkout_steps s
    JOIN (SELECT DISTINCT visit_id FROM kalacar_checkout_steps WHERE ${IN_RANGE} AND step IN (${marks(FURTHER)})) further ON further.visit_id=s.visit_id
    WHERE s.noted_at >= NOW() - INTERVAL ? SECOND AND s.noted_at < NOW() - INTERVAL ? SECOND ORDER BY s.id DESC LIMIT 100000`, [...range, ...FURTHER, ...range]);
  const journeys = groupJourneys(rows.reverse().map(({ id, step, detail, app, device, notedAt }) => ({ id, step, detail, app, device, at: notedAt })), paidIds);
  return {
    summary: { ...summarise(journeys, Number(total?.visitors ?? 0)), since: first?.since?.toISOString() ?? null },
    journeys: journeys.filter(visit => visit.reached.includes("checkout")).sort((a, b) => b.lastAt.localeCompare(a.lastAt)),
  };
}

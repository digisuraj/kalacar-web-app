import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchRetry } from "@/lib/fetch-retry";

afterEach(() => vi.unstubAllGlobals());
const answers = (...list: (number | "offline")[]) => {
  const send = vi.fn(async () => { const next = list.shift()!; if (next === "offline") throw new Error("offline"); return new Response("{}", { status: next }); });
  vi.stubGlobal("fetch", send);
  return send;
};

describe("loading shop data", () => {
  it("tries again while the server is waking up", async () => {
    const send = answers("offline", 503, 200);
    expect((await fetchRetry("/api/products", [0, 0, 0])).status).toBe(200);
    expect(send).toHaveBeenCalledTimes(3);
  });
  it("doesn't repeat an answer that won't change, like a closed shop", async () => {
    const send = answers(403);
    expect((await fetchRetry("/api/products", [0, 0])).status).toBe(403);
    expect(send).toHaveBeenCalledTimes(1);
  });
  it("gives up in the end", async () => {
    answers(503, 503);
    expect((await fetchRetry("/x", [0])).status).toBe(503);
    answers("offline", "offline");
    await expect(fetchRetry("/x", [0])).rejects.toThrow("offline");
  });
});

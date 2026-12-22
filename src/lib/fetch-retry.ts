// The server sleeps after a few quiet minutes and restarts on every deploy, so a page's first request can be slow,
// fail, or get a 5xx. Trying again after a moment is what a shopper would do by reloading.
const WAITS_MS = [1_000, 3_000, 6_000];
const TIMEOUT_MS = 15_000;

/** A GET that tries again when the server can't be reached or answers 5xx. Any other answer is returned as it is. */
export async function fetchRetry(url: string, waits: number[] = WAITS_MS): Promise<Response> {
  for (let attempt = 0; ; attempt += 1) {
    const last = attempt >= waits.length;
    try {
      const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (response.status < 500 || last) return response;
    } catch (error) { if (last) throw error; }
    await new Promise(resolve => setTimeout(resolve, waits[attempt]));
  }
}

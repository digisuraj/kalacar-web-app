import { cacheLife, cacheTag } from "next/cache";
import type { SiteContent } from "@/data/site-content";
import { getSiteContent } from "@/lib/site-content";

export const SITE_CONTENT_TAG = "site-content";

/**
 * The owner's texts, photos and logo, sent with every page so the built-in ones never show first.
 * Read once a minute at most; saving in the dashboard clears it straight away. Null if it can't be read.
 */
export async function cachedSiteContent(): Promise<SiteContent | null> {
  "use cache";
  cacheTag(SITE_CONTENT_TAG);
  cacheLife("minutes");
  try { return JSON.parse(JSON.stringify(await getSiteContent())) as SiteContent; }
  catch { return null; }
}

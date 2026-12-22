import { describe, expect, it } from "vitest";
import { PAGE_DEFAULTS } from "@/data/page-defaults";

describe("page text", () => {
  it("doesn't promise gift packaging, which Kalacar doesn't offer", () => {
    for (const page of PAGE_DEFAULTS) expect(`${page.intro} ${page.seoDescription} ${page.content}`, page.slug).not.toMatch(/gift[- ](ready|packag|wrap)|gift wrapped/i);
  });
});

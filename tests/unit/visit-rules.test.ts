import { describe, expect, it } from "vitest";
import { UNNAMED_META, isRobot, parseCampaign, parseVisit, readArrival, visitCode } from "@/lib/visit-rules";

const ID = "11111111-1111-4111-8111-111111111111";

describe("which ad a visit came from", () => {
  it("treats the owner's name, the link and Meta's own name as the same ad", () => {
    expect(visitCode(" Krishna Reel 1 ")).toBe("krishna-reel-1");
    expect(visitCode("krishna-reel-1")).toBe("krishna-reel-1");
    expect(visitCode("कृष्ण रील १")).toBe("कृष्ण-रील-१");
    expect(visitCode("a".repeat(59) + " b")).toBe("a".repeat(59));
  });
  it("reads the ad from the link", () => {
    expect(readArrival("?utm_source=ig&utm_campaign=Diwali+Sale&utm_content=Krishna%20Reel%201&fbclid=x")).toEqual({ code: "krishna-reel-1", campaign: "diwali-sale" });
    expect(readArrival("?ad=bio")).toEqual({ code: "bio", campaign: "" });
    expect(readArrival("?utm_campaign=launch")).toEqual({ code: "launch", campaign: "launch" });
    expect(readArrival("?fbclid=abc")).toEqual({ code: UNNAMED_META, campaign: "" });
    expect(readArrival("?utm_content={{ad.name}}")).toBeNull();
    expect(readArrival("?colour=gold")).toBeNull();
  });
  it("accepts only well-formed steps", () => {
    expect(parseVisit({ id: ID, code: "Reel 1", campaign: "", step: "bag" })).toEqual({ id: ID, code: "reel-1", campaign: "", step: "bag" });
    expect(parseVisit({ id: "1", code: "reel", step: "bag" })).toBeNull();
    expect(parseVisit({ id: ID, code: "reel", step: "paid" })).toBeNull();
    expect(parseVisit(null)).toBeNull();
  });
  it("leaves robots out but not Instagram's own browser", () => {
    expect(isRobot("facebookexternalhit/1.1")).toBe(true);
    expect(isRobot("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 400.0")).toBe(false);
  });
  it("checks what the owner types", () => {
    expect(parseCampaign({ name: " Reel  1 ", path: "/products/cute-krishna" })).toEqual({ value: { name: "Reel 1", path: "/products/cute-krishna" } });
    expect(parseCampaign({ spend: 500 })).toEqual({ value: { spend: 500 } });
    expect(parseCampaign({ spend: null })).toEqual({ value: { spend: null } });
    for (const bad of [{ name: "!!" }, { spend: -1 }, { spend: 1.5 }, { path: "https://evil.test" }, {}]) expect(parseCampaign(bad)).toHaveProperty("error");
  });
});

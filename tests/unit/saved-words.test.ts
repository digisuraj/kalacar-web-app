import { describe, expect, it } from "vitest";
import { fixHighlights, fixHome, fixShipping } from "@/lib/saved-words";

describe("corrections to saved words", () => {
  it("swaps the two highlights in place and leaves others alone", () => {
    expect(fixHighlights(["Premium Build Quality", "Easy to Clean", "Breakage Protection", "Gift Packaging Available"])).toEqual(["Premium Build Quality", "Easy to Clean", "Painted by Hand", "Perfect for Loved Ones"]);
    expect(fixHighlights(["Painted by Hand", "Breakage Protection"])).toEqual(["Painted by Hand"]);
    expect(fixHighlights(["Something else"])).toEqual(["Something else"]);
  });
  it("removes only the two wrong sentences from Shipping", () => {
    expect(fixShipping("<p>Delivery is free on every order. The total you see at checkout is the total you pay. Delivery Charges Will be visible on Cart Page for Exceptional Cases.</p><h2>Packaging</h2><p>Each murti is wrapped in shock-resistant protective layers. If you add gift-ready packaging at checkout, it is gift wrapped as well.</p>"))
      .toBe("<p>Delivery is free on every order. The total you see at checkout is the total you pay.</p><h2>Packaging</h2><p>Each murti is wrapped in shock-resistant protective layers.</p>");
    expect(fixShipping("<p>Free.</p><p>Delivery&nbsp;Charges Will be visible on Cart Page for Exceptional Cases</p>")).toBe("<p>Free.</p>");
    expect(fixShipping("<p>Delivery is free.</p>")).toBe("<p>Delivery is free.</p>");
  });
  it("corrects the home page words", () => {
    expect(fixHome('{"a":"Real Google reviews of Murtiverse, our Brother studio. Same hands","b":"small devotional murtis for your Desk,Car, Devghar, or a quiet corner"}')).toBe('{"a":"Real Google reviews of Murtiverse, our sister studio. Same hands","b":"small devotional murtis for your desk, car, Devghar, or a quiet corner"}');
  });
});

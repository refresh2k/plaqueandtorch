import { describe, expect, it } from "vitest";
import { classifyEra, extractYear } from "./era.js";
import { ALL_MARKERS } from "./markers.js";

describe("era classifier", () => {
  it("maps Civil War markers to civil-war", () => {
    expect(
      classifyEra({
        title: "Battle of Baton Rouge 1862",
        inscription: "Confederate troops under General Breckinridge attacked Union forces holding the city.",
      }),
    ).toBe("civil-war");
  });

  it("maps water stories to bayou", () => {
    expect(
      classifyEra({
        title: "Life on the River",
        inscription: "Steamboats and ferries worked the levee while shrimp boats filled the harbor.",
      }),
    ).toBe("bayou");
  });

  it("maps highways and flight to modern", () => {
    expect(
      classifyEra({
        title: "Route 66 Neon",
        inscription: "The interstate motel and drive-in served automobile travelers past the airport.",
      }),
    ).toBe("modern");
  });

  it("falls back to modern when nothing matches", () => {
    expect(classifyEra({ title: "Obscure Rock", inscription: "A very old quiet stone sits here." })).toBe("modern");
  });

  it("gives every seeded marker a valid theme with all three in use", () => {
    const eras = new Set(ALL_MARKERS.map((m) => m.era));
    expect(eras).toEqual(new Set(["civil-war", "bayou", "modern"]));
  });

  it("extracts the event year, skipping erection years", () => {
    expect(
      extractYear({ title: "Siege", inscription: "The siege ran May 21 until July 8, 1863. Erected 1978 by the parish." }),
    ).toBe(1863);
    expect(extractYear({ title: "No dates", inscription: "Nothing dated here." })).toBeNull();
  });
});

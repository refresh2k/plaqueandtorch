import { describe, expect, it } from "vitest";
import { SEED_MARKERS } from "./data/markers.js";
import { ALL_MARKERS, DEMO_MARKERS, PLACED_MARKERS, getMarker } from "./markers.js";

describe("seed data", () => {
  it("holds 450 markers with the verified full-text/coords counts", () => {
    expect(SEED_MARKERS).toHaveLength(450);
    expect(SEED_MARKERS.filter((m) => m.fullText)).toHaveLength(359);
    // 358 plaque-exact seed coordinates + 92 town-level resolutions for
    // seeds that carry no Coordinates line (flagged approxCoords) = 450
    // placed, zero nulls, zero invented coordinates.
    expect(SEED_MARKERS.filter((m) => m.lat !== null && m.lng !== null)).toHaveLength(450);
    expect(SEED_MARKERS.filter((m) => m.approxCoords)).toHaveLength(92);
    expect(SEED_MARKERS.filter((m) => !m.approxCoords)).toHaveLength(358);
  });

  it("gives every marker an id, title, inscription, and source link", () => {
    // ne-04/ne-09 shipped with blank inscriptions and were filled from
    // History Nebraska (Nov 2026); no seed is blank now. The parser keeps
    // any future blank empty (never fabricates) and the quiz/story
    // fallbacks cover it.
    const empty = SEED_MARKERS.filter((m) => m.inscription.trim().length === 0);
    expect(empty.map((m) => m.id).sort()).toEqual([]);
    for (const m of SEED_MARKERS) {
      expect(m.id).toMatch(/^[a-z]{2}-\d{2}$/);
      expect(m.title.length).toBeGreaterThan(0);
      expect(m.source).toMatch(/^https?:\/\//);
    }
    expect(new Set(SEED_MARKERS.map((m) => m.id)).size).toBe(450);
  });

  it("covers 50 states x 9 markers", () => {
    const states = new Set(SEED_MARKERS.map((m) => m.state));
    expect(states.size).toBe(50);
    for (const s of states) {
      expect(SEED_MARKERS.filter((m) => m.state === s)).toHaveLength(9);
    }
  });

  it("keeps coordinates in plausible US ranges", () => {
    for (const m of PLACED_MARKERS) {
      expect(m.lat as number).toBeGreaterThanOrEqual(17);
      expect(m.lat as number).toBeLessThanOrEqual(72);
      expect(m.lng as number).toBeGreaterThanOrEqual(-180);
      expect(m.lng as number).toBeLessThanOrEqual(-60);
    }
  });

  it("serves the Louisiana/Gulf Coast demo slice first (25 placed)", () => {
    // Frozen fixture slice: exactly the 25 seed-placed markers even though
    // the two town-resolved Louisiana markers now place on the map too.
    expect(DEMO_MARKERS).toHaveLength(25);
    for (const m of DEMO_MARKERS) {
      expect(["Louisiana", "Mississippi", "Alabama"]).toContain(m.state);
      expect(m.lat).not.toBeNull();
      expect(m.approxCoords).not.toBe(true);
    }
  });

  it("loads the full 450 behind the slice with era + year enrichment", () => {
    expect(ALL_MARKERS).toHaveLength(450);
    for (const m of ALL_MARKERS) {
      expect(["civil-war", "bayou", "modern"]).toContain(m.era);
    }
    expect(getMarker("la-01")?.title).toMatch(/Baton Rouge/);
    expect(getMarker("nope")).toBeUndefined();
  });
});

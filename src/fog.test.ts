import { describe, expect, it } from "vitest";
import {
  COUNTY_CONQUER_COUNT,
  MARKER_REVEAL_RADIUS_KM,
  RUMORED_NEXT_COUNT,
  STARTING_LIT_RADIUS_KM,
} from "./game-config.js";
import {
  applyQuestBonus,
  conquerMarker,
  homeLitCircle,
  isLit,
  uncoveredFraction,
  visibleMarkers,
} from "./fog.js";
import { DEMO_MARKERS, getMarker } from "./markers.js";
import { emptyProgress, type GameProgress, type Marker } from "./types.js";

function homeProgress(): GameProgress {
  return {
    ...emptyProgress(),
    hometown: { label: "Lafayette, LA", lat: 30.2241, lng: -92.0198 },
    lit: [homeLitCircle(30.2241, -92.0198)],
  };
}

describe("fog of war", () => {
  it("lights the home region and hides the dark", () => {
    const p = homeProgress();
    expect(isLit(30.2241, -92.0198, p.lit)).toBe(true);
    expect(isLit(40.71, -74.0, p.lit)).toBe(false);
    const visible = visibleMarkers(DEMO_MARKERS, p);
    // Tuned: ~5-10 playable markers at start.
    expect(visible.length).toBeGreaterThanOrEqual(5);
    expect(visible.length).toBeLessThanOrEqual(10);
    expect(uncoveredFraction(DEMO_MARKERS, p)).toBeGreaterThan(0);
    expect(uncoveredFraction(DEMO_MARKERS, p)).toBeLessThan(1);
  });

  it("starting radius constant matches the tuned default", () => {
    expect(STARTING_LIT_RADIUS_KM).toBe(170);
    expect(MARKER_REVEAL_RADIUS_KM).toBe(150);
  });

  it("conquering lights territory and rumors the next-nearest", () => {
    const p = homeProgress();
    const first = visibleMarkers(DEMO_MARKERS, p)[0] as Marker;
    const next = conquerMarker(p, first, DEMO_MARKERS);
    expect(next.conquered).toContain(first.id);
    expect(next.lit.length).toBe(p.lit.length + 1);
    expect(next.rumored.length).toBe(RUMORED_NEXT_COUNT);
    for (const id of next.rumored) {
      expect(id).not.toBe(first.id);
      expect(next.conquered).not.toContain(id);
    }
    // Conquering is idempotent.
    expect(conquerMarker(next, first, DEMO_MARKERS)).toEqual(next);
  });

  it("rumors prefer dark markers so conquest pushes outward", () => {
    const p = homeProgress();
    const next = conquerMarker(p, getMarker("la-01") as Marker, DEMO_MARKERS);
    // Fort Livingston + Millikens Bend are dark from Lafayette and nearest
    // to Baton Rouge among the dark — both should surface as rumors.
    expect(next.rumored).toContain("la-09");
    const before = visibleMarkers(DEMO_MARKERS, p).length;
    const after = visibleMarkers(DEMO_MARKERS, next).length;
    expect(after).toBeGreaterThan(before);
  });

  it("rumored markers are visible even outside lit circles", () => {
    const p = homeProgress();
    const far = DEMO_MARKERS.filter(
      (m) => m.lat !== null && m.lng !== null && !isLit(m.lat, m.lng, p.lit),
    )[0] as Marker;
    expect(visibleMarkers(DEMO_MARKERS, p).map((m) => m.id)).not.toContain(far.id);
    const rumored = { ...p, rumored: [far.id] };
    expect(visibleMarkers(DEMO_MARKERS, rumored).map((m) => m.id)).toContain(far.id);
  });

  it("lights a county at COUNTY_CONQUER_COUNT, never at 100% of real markers", () => {
    expect(COUNTY_CONQUER_COUNT).toBe(3);
    // East Baton Rouge Parish holds la-01 + la-02 (2 seeded) → conquering
    // both lights it via the all-seeded rule, without needing the real
    // world's full marker census.
    let p = homeProgress();
    p = conquerMarker(p, getMarker("la-01") as Marker, DEMO_MARKERS);
    expect(p.litCounties).toHaveLength(0);
    p = conquerMarker(p, getMarker("la-02") as Marker, DEMO_MARKERS);
    expect(p.litCounties.some((k) => k.includes("East Baton Rouge"))).toBe(true);
    expect(p.litStates).toContain("Louisiana");
  });

  it("quest completion lights a bonus circle without conquering anything", () => {
    const p = homeProgress();
    const litBefore = p.lit.length;
    const next = applyQuestBonus(p, ["la-01", "la-02"], "q-test", getMarker);
    expect(next.lit.length).toBe(litBefore + 1);
    expect(next.conquered).toEqual(p.conquered);
  });
});

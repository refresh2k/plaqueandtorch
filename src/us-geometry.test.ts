import { describe, expect, it } from "vitest";
import { GREAT_LAKES, STATE_BORDERS, US_LAND } from "./data/us-geometry.js";
import { MAP_BOUNDS } from "./data/us-outline.js";

type Ring = [number, number][];

function bbox(rings: Ring[]): {
  minLng: number;
  maxLng: number;
  minLat: number;
  maxLat: number;
} {
  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const ring of rings) {
    for (const [lng, lat] of ring) {
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
  }
  return { minLng, maxLng, minLat, maxLat };
}

function ringCenter(ring: Ring): [number, number] {
  let sx = 0;
  let sy = 0;
  for (const [lng, lat] of ring) {
    sx += lng;
    sy += lat;
  }
  return [sx / ring.length, sy / ring.length];
}

/** Min distance from a point to any segment of any ring. */
function minSegDist(rings: Ring[], p: [number, number]): number {
  let best = Infinity;
  for (const ring of rings) {
    for (let i = 0; i + 1 < ring.length; i++) {
      const a = ring[i] as [number, number];
      const b = ring[i + 1] as [number, number];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const l2 = dx * dx + dy * dy;
      const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2));
      best = Math.min(best, Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy)));
    }
  }
  return best;
}

function expectCleanRings(rings: Ring[], label: string): void {
  expect(rings.length, `${label}: ring count`).toBeGreaterThan(0);
  for (const ring of rings) {
    expect(ring.length, `${label}: ring has points`).toBeGreaterThanOrEqual(4);
    const first = ring[0] as [number, number];
    const last = ring[ring.length - 1] as [number, number];
    expect([last[0], last[1]], `${label}: ring is closed`).toEqual([first[0], first[1]]);
    for (const [lng, lat] of ring) {
      expect(Number.isFinite(lng) && Number.isFinite(lat), `${label}: finite coords`).toBe(true);
      expect(lng, `${label}: lng inside MAP_BOUNDS (no clamp smears)`).toBeGreaterThanOrEqual(
        MAP_BOUNDS.minLng,
      );
      expect(lng, `${label}: lng inside MAP_BOUNDS (no clamp smears)`).toBeLessThanOrEqual(
        MAP_BOUNDS.maxLng,
      );
      expect(lat, `${label}: lat inside MAP_BOUNDS (no clamp smears)`).toBeGreaterThanOrEqual(
        MAP_BOUNDS.minLat,
      );
      expect(lat, `${label}: lat inside MAP_BOUNDS (no clamp smears)`).toBeLessThanOrEqual(
        MAP_BOUNDS.maxLat,
      );
    }
  }
}

describe("us-geometry (real boundary data)", () => {
  it("US_LAND spans the continental US", () => {
    expectCleanRings(US_LAND, "US_LAND");
    const total = US_LAND.reduce((n, r) => n + r.length, 0);
    expect(total, "real data, not a hand ring").toBeGreaterThan(2000);
    const b = bbox(US_LAND);
    expect(b.minLng).toBeGreaterThanOrEqual(-125.5);
    expect(b.minLng).toBeLessThanOrEqual(-124);
    expect(b.maxLng).toBeGreaterThanOrEqual(-67.5);
    expect(b.maxLng).toBeLessThanOrEqual(-66.5);
    expect(b.minLat).toBeGreaterThanOrEqual(24);
    expect(b.minLat).toBeLessThanOrEqual(25);
    expect(b.maxLat).toBeGreaterThanOrEqual(49);
    expect(b.maxLat).toBeLessThanOrEqual(49.8);
  });

  it("US_LAND has no Alaska/Hawaii/territory geometry", () => {
    const b = bbox(US_LAND);
    // Alaska reaches lng -180..-130 and lat 51+; Hawaii sits at lat ~19-22.
    expect(b.minLng).toBeGreaterThan(-126);
    expect(b.maxLat).toBeLessThan(50);
    expect(b.minLat).toBeGreaterThan(23);
  });

  it("US_LAND coastline passes known coastal points", () => {
    expect(minSegDist(US_LAND, [-124.7, 48.4])).toBeLessThan(0.1); // Cape Flattery
    expect(minSegDist(US_LAND, [-81.8, 24.6])).toBeLessThan(0.1); // Key West
    expect(minSegDist(US_LAND, [-68.2, 44.3])).toBeLessThan(0.15); // Maine coast
    expect(minSegDist(US_LAND, [-97.2, 26.0])).toBeLessThan(0.15); // S. Texas Gulf
  });

  it("STATE_BORDERS covers the CONUS states + DC", () => {
    expectCleanRings(STATE_BORDERS, "STATE_BORDERS");
    // 48 states + DC at minimum (islands add more rings).
    expect(STATE_BORDERS.length).toBeGreaterThanOrEqual(49);
    const total = STATE_BORDERS.reduce((n, r) => n + r.length, 0);
    expect(total, "real data, not hand segments").toBeGreaterThan(3000);
  });

  it("STATE_BORDERS follows known state lines", () => {
    expect(minSegDist(STATE_BORDERS, [-109.045, 36.999])).toBeLessThan(0.02); // Four Corners
    expect(minSegDist(STATE_BORDERS, [-100, 49])).toBeLessThan(0.02); // 49th parallel
    expect(minSegDist(STATE_BORDERS, [-93, 33])).toBeLessThan(0.1); // LA north border
    expect(minSegDist(STATE_BORDERS, [-103, 34])).toBeLessThan(0.1); // TX/NM line
    expect(minSegDist(STATE_BORDERS, [-82.5, 30.6])).toBeLessThan(0.1); // FL/GA line
  });

  it("GREAT_LAKES holds the five Great Lakes", () => {
    expectCleanRings(GREAT_LAKES, "GREAT_LAKES");
    expect(GREAT_LAKES.length).toBe(5);
    // Each lake's centroid must land near its known center.
    const expected: [number, number][] = [
      [-81.6, 42.2], // Erie
      [-77.2, 43.9], // Ontario
      [-86.5, 44.6], // Michigan
      [-87.5, 47.5], // Superior
      [-82.1, 45.1], // Huron
    ];
    const centers = GREAT_LAKES.map(ringCenter);
    for (const want of expected) {
      const d = Math.min(...centers.map((c) => Math.hypot(c[0] - want[0], c[1] - want[1])));
      expect(d, `lake near ${want}`).toBeLessThan(1.0);
    }
  });

  it("total bundled geometry stays reasonable for an offline bundle", () => {
    const total =
      US_LAND.reduce((n, r) => n + r.length, 0) +
      STATE_BORDERS.reduce((n, r) => n + r.length, 0) +
      GREAT_LAKES.reduce((n, r) => n + r.length, 0);
    expect(total).toBeLessThan(60000);
  });
});

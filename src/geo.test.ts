import { describe, expect, it } from "vitest";
import { haversineKm, mulberry32 } from "./geo.js";

describe("geo", () => {
  it("measures Lafayette → New Orleans at ~190 km", () => {
    const d = haversineKm(30.2241, -92.0198, 29.95, -90.07);
    expect(d).toBeGreaterThan(170);
    expect(d).toBeLessThan(210);
  });

  it("returns 0 for identical points", () => {
    expect(haversineKm(30, -90, 30, -90)).toBe(0);
  });

  it("is symmetric", () => {
    expect(haversineKm(30, -90, 35, -85)).toBeCloseTo(haversineKm(35, -85, 30, -90), 9);
  });

  it("mulberry32 is deterministic per seed", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    expect(mulberry32(1)()).not.toBe(mulberry32(2)());
  });
});

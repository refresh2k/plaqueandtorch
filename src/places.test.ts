import { describe, expect, it } from "vitest";
import { exactZipHit, loadPlaces, searchPlaces } from "./data/places.js";

describe("starting-point places", () => {
  it("bundles full city/ZIP counts", async () => {
    const index = await loadPlaces();
    expect(index.cities.length).toBeGreaterThan(37000);
    expect(index.zips.length).toBeGreaterThan(40000);
  });

  it("resolves ZIP 70507 to Lafayette, LA", async () => {
    const index = await loadPlaces();
    const hits = searchPlaces(index, "70507");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.kind).toBe("zip");
    expect(hits[0]!.chip).toBe("70507 · Lafayette, LA");
    expect(hits[0]!.label).toBe("70507 · Lafayette, LA");
    expect(hits[0]!.lat).toBeCloseTo(30.28, 1);
    expect(hits[0]!.lng).toBeCloseTo(-92.02, 1);
  });

  it("flags an exact 5-digit ZIP for auto-confirm", async () => {
    const index = await loadPlaces();
    const exact = searchPlaces(index, "70507");
    expect(exactZipHit(exact, "70507")).toBe(exact[0]);
    const partial = searchPlaces(index, "7050");
    expect(exactZipHit(partial, "7050")).toBeNull();
    const name = searchPlaces(index, "Lafa");
    expect(exactZipHit(name, "Lafa")).toBeNull();
  });

  it("returns no hits for an unknown ZIP", async () => {
    const index = await loadPlaces();
    expect(searchPlaces(index, "00000")).toEqual([]);
    expect(searchPlaces(index, "00000 · Nowhere, XX")).toEqual([]);
  });

  it("resolves a saved ZIP label back to its ZIP", async () => {
    const index = await loadPlaces();
    const hits = searchPlaces(index, "70507 · Lafayette, LA");
    expect(hits).toHaveLength(1);
    expect(hits[0]!.kind).toBe("zip");
    expect(hits[0]!.name).toBe("70507");
    expect(hits[0]!.label).toBe("70507 · Lafayette, LA");
    expect(hits[0]!.lat).toBeCloseTo(30.28, 1);
  });

  it("confirms a saved ZIP label on submit only", async () => {
    const index = await loadPlaces();
    const hits = searchPlaces(index, "70507 · Lafayette, LA");
    // Type-ahead: a chip, never an instant confirm mid-keystroke.
    expect(exactZipHit(hits, "70507 · Lafayette, LA")).toBeNull();
    // Submit ("Light the map"): confirms like a bare ZIP.
    expect(
      exactZipHit(hits, "70507 · Lafayette, LA", { labelOk: true }),
    ).toBe(hits[0]);
  });

  it("resolves city + state with a 2-letter abbr", async () => {
    const index = await loadPlaces();
    const hits = searchPlaces(index, "Lafayette, LA");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]!.kind).toBe("city");
    expect(hits[0]!.chip).toBe("Lafayette, LA");
  });

  it("keeps whole-state starting points as the first chip", async () => {
    const index = await loadPlaces();
    const full = searchPlaces(index, "Louisiana");
    expect(full.length).toBeGreaterThan(0);
    expect(full[0]!.kind).toBe("state");
    expect(full[0]!.chip).toBe("Louisiana");
    const abbr = searchPlaces(index, "LA");
    expect(abbr.some((h) => h.kind === "state" && h.chip === "Louisiana")).toBe(true);
  });

  it("suggests on partial names", async () => {
    const index = await loadPlaces();
    const hits = searchPlaces(index, "Lafa");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.some((h) => h.chip === "Lafayette, LA")).toBe(true);
  });

  it("suggests ZIP chips on partial ZIPs", async () => {
    const index = await loadPlaces();
    const hits = searchPlaces(index, "7050");
    expect(hits).toHaveLength(3);
    expect(hits.every((h) => h.kind === "zip")).toBe(true);
    expect(hits[0]!.chip).toBe("70501 · Lafayette, LA");
    const wider = searchPlaces(index, "7050", 10);
    expect(wider.some((h) => h.chip === "70507 · Lafayette, LA")).toBe(true);
  });

  it("needs at least 2 characters", async () => {
    const index = await loadPlaces();
    expect(searchPlaces(index, "L")).toEqual([]);
    expect(searchPlaces(index, "")).toEqual([]);
  });
});

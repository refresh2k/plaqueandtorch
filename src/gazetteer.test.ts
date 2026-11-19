import { describe, expect, it } from "vitest";
import { lookupHometown } from "./data/gazetteer.js";

describe("gazetteer", () => {
  it("resolves city + state", () => {
    const hits = lookupHometown("Lafayette, LA");
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits[0]!.label).toBe("Lafayette, LA");
    expect(hits[0]!.lat).toBeCloseTo(30.22, 1);
  });

  it("resolves full state names and bare cities", () => {
    expect(lookupHometown("Natchez, Mississippi")[0]!.label).toBe("Natchez, MS");
    expect(lookupHometown("biloxi")[0]!.label).toBe("Biloxi, MS");
  });

  it("returns candidates for ambiguous cities", () => {
    const hits = lookupHometown("Portland");
    expect(hits.length).toBeGreaterThanOrEqual(2);
  });

  it("falls back to state centroids", () => {
    const hits = lookupHometown("Louisiana");
    expect(hits).toHaveLength(1);
    expect(hits[0]!.label).toBe("Louisiana");
  });

  it("returns empty for unknown places", () => {
    expect(lookupHometown("Zzxqy Prussia")).toEqual([]);
    expect(lookupHometown("")).toEqual([]);
  });
});

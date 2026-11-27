import { describe, expect, it } from "vitest";
import { emptyProgress, type Marker } from "./types.js";
import {
  distanceFromHomeKm,
  formatDistanceKm,
  kmToMiles,
  markerStatus,
  orderNeighbors,
  STATUS_LABEL,
} from "./map-drawer.js";

function marker(over: Partial<Marker> & { id: string }): Marker {
  return {
    state: "Louisiana",
    title: over.id,
    location: "Test",
    county: "Test County",
    lat: 30.0,
    lng: -92.0,
    fullText: true,
    inscription: "x",
    source: "https://example.com",
    era: "bayou",
    year: null,
    ...over,
  };
}

describe("markerStatus", () => {
  it("labels conquered, rumored, and open markers", () => {
    const m = marker({ id: "m1", lat: 30.0, lng: -92.0 });
    const base = emptyProgress();
    // No lit circles, not rumored: open (playable where visible).
    expect(markerStatus(m, base)).toBe("open");
    expect(STATUS_LABEL.open).toBe("Open");

    const rumored = { ...base, rumored: ["m1"] };
    expect(markerStatus(m, rumored)).toBe("rumored");
    expect(STATUS_LABEL.rumored).toBe("Heard about");

    const done = { ...base, conquered: ["m1"], rumored: ["m1"] };
    expect(markerStatus(m, done)).toBe("conquered");
    expect(STATUS_LABEL.conquered).toBe("Conquered");
  });

  it("rumored markers inside lit land read as open", () => {
    const m = marker({ id: "m1", lat: 30.0, lng: -92.0 });
    const p = {
      ...emptyProgress(),
      rumored: ["m1"],
      lit: [{ lat: 30.0, lng: -92.0, radiusKm: 170, reason: "home" }],
    };
    expect(markerStatus(m, p)).toBe("open");
  });
});

describe("distance copy", () => {
  it("converts km to miles", () => {
    expect(kmToMiles(1.609344)).toBeCloseTo(1, 9);
  });

  it("formats short hops with one decimal, long hauls whole", () => {
    expect(formatDistanceKm(0.5)).toBe("0.3 mi");
    expect(formatDistanceKm(100)).toBe("62 mi");
  });

  it("measures from home, null when unplaced", () => {
    const home = { lat: 30.22, lng: -92.02 };
    const m = marker({ id: "m1", lat: 30.22, lng: -92.02 });
    expect(distanceFromHomeKm(m, home)).toBeCloseTo(0, 9);
    const lost = marker({ id: "m2", lat: null, lng: null });
    expect(distanceFromHomeKm(lost, home)).toBeNull();
  });
});

describe("orderNeighbors", () => {
  it("sorts by distance from the current marker, current first", () => {
    const near = marker({ id: "near", lat: 30.01, lng: -92.0 });
    const far = marker({ id: "far", lat: 31.0, lng: -92.0 });
    const cur = marker({ id: "cur", lat: 30.0, lng: -92.0 });
    const ordered = orderNeighbors([far, cur, near], "cur");
    expect(ordered.map((m) => m.id)).toEqual(["cur", "near", "far"]);
  });

  it("falls back to id order when the current marker is unknown", () => {
    const b = marker({ id: "b" });
    const a = marker({ id: "a" });
    expect(orderNeighbors([b, a], "zzz").map((m) => m.id)).toEqual(["a", "b"]);
  });
});

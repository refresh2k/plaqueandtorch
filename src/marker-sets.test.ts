/**
 * One national marker set: exactly one set exists, holding every placed
 * marker in the country. Stored set preferences and Remote Config values
 * are inert — they never crash and never narrow the set.
 */
import { describe, expect, it } from "vitest";
import { STARTING_LIT_RADIUS_KM } from "./game-config.js";
import { homeLitCircle, visibleMarkers } from "./fog.js";
import { haversineKm } from "./geo.js";
import {
  ACTIVE_SET_PARAM,
  activeMarkers,
  activeMarkerSet,
  bundledMarkerSetIds,
  bundledMarkerSets,
  DEFAULT_MARKER_SET_ID,
  onActiveSetChange,
  registerMarkerSetForTest,
  resetActiveMarkerSetForTest,
  resolveMarkerSet,
  setActiveMarkerSetId,
  stateSetId,
  unregisterMarkerSetForTest,
} from "./marker-sets.js";
import { ALL_MARKERS, PLACED_MARKERS } from "./markers.js";
import { fetchActiveMarkerSetId } from "./remote-config.js";
import { emptyProgress } from "./types.js";
import { formatProgress } from "./views/common.js";

describe("one national marker set", () => {
  it("ships exactly one set, named United States, with all 450 placed markers", () => {
    expect(DEFAULT_MARKER_SET_ID).toBe("united-states");
    expect(bundledMarkerSetIds()).toEqual(["united-states"]);
    expect(bundledMarkerSets()).toHaveLength(1);
    const set = activeMarkerSet();
    expect(set.id).toBe("united-states");
    expect(set.name).toBe("United States");
    expect(set.markers).toHaveLength(450);
    expect(activeMarkers()).toHaveLength(450);
    expect(activeMarkers()).toEqual(PLACED_MARKERS);
    expect(ALL_MARKERS).toHaveLength(450);
  });

  it("ignores legacy and unknown set IDs — nothing narrows the set", () => {
    for (const id of [
      "gulf-south-demo",
      "state-tx",
      "state-mo",
      stateSetId("Missouri"),
      "no-such-set",
      "",
    ]) {
      expect(resolveMarkerSet(id).id).toBe("united-states");
      const set = setActiveMarkerSetId(id);
      expect(set.id).toBe("united-states");
      expect(set.markers).toHaveLength(450);
    }
    expect(activeMarkerSet().id).toBe("united-states");
    expect(activeMarkers()).toHaveLength(450);
  });

  it("treats the Remote Config value as inert", async () => {
    const fetched = await fetchActiveMarkerSetId();
    expect(fetched).toEqual({ id: DEFAULT_MARKER_SET_ID, source: "default" });
    // Whatever the config names — even a Sampler-era ID — the set stays whole.
    for (const id of [fetched.id, "gulf-south-demo", "state-tx"]) {
      setActiveMarkerSetId(id);
      expect(activeMarkers()).toHaveLength(450);
    }
    expect(ACTIVE_SET_PARAM).toBe("active_marker_set");
  });

  it("notifies listeners with the national set; test helpers stay harmless", () => {
    const seen: string[] = [];
    const off = onActiveSetChange((s) => seen.push(s.name));
    setActiveMarkerSetId("gulf-south-demo");
    off();
    setActiveMarkerSetId("state-tx");
    expect(seen).toEqual(["United States"]);
    registerMarkerSetForTest({
      id: "fixture",
      name: "Fixture",
      topic: "tests",
      markers: [],
    });
    unregisterMarkerSetForTest("fixture");
    resetActiveMarkerSetForTest();
    expect(activeMarkers()).toHaveLength(450);
  });

  it("lights at least one marker from a Fort Worth spawn", () => {
    const lat = 32.7813;
    const lng = -97.3466;
    const circle = homeLitCircle(lat, lng, activeMarkers());
    let nearest = Number.POSITIVE_INFINITY;
    for (const m of activeMarkers()) {
      nearest = Math.min(
        nearest,
        haversineKm(lat, lng, m.lat as number, m.lng as number),
      );
    }
    expect(circle.reason).toBe("home");
    expect(circle.radiusKm).toBeCloseTo(
      Math.max(STARTING_LIT_RADIUS_KM, nearest + 25),
      6,
    );
    const progress = { ...emptyProgress(), lit: [circle] };
    const visible = visibleMarkers(activeMarkers(), progress);
    expect(visible.length).toBeGreaterThanOrEqual(1);
    // The guarantee holds for the exact nearest marker, not just nearby ones.
    expect(nearest).toBeLessThanOrEqual(circle.radiusKm);
  });

  it("keeps the tuned 170 km circle at Lafayette with its nearby markers", () => {
    const circle = homeLitCircle(30.2241, -92.0198, activeMarkers());
    expect(circle.radiusKm).toBe(STARTING_LIT_RADIUS_KM);
    const progress = { ...emptyProgress(), lit: [{ ...circle }] };
    const visible = visibleMarkers(activeMarkers(), progress);
    expect(visible.length).toBeGreaterThanOrEqual(5);
    expect(visible.map((m) => m.id)).toContain("la-01");
  });

  it("reads progress totals against the national 450", () => {
    const fresh = emptyProgress();
    expect(formatProgress(fresh, activeMarkers().length)).toContain("0/450 markers");
    const played = { ...fresh, conquered: ["la-01", "tx-01"] };
    expect(formatProgress(played, activeMarkers().length)).toContain("2/450 markers");
  });
});

/**
 * Remote Config marker sets (concept): flipping the set ID loads the set
 * the config names. The fixture set lives in THIS file only — it is never
 * shipped as real markers.
 */
import { afterEach, describe, expect, it } from "vitest";
import { DEMO_MARKERS } from "./markers.js";
import {
  ACTIVE_SET_PARAM,
  activeMarkers,
  activeMarkerSet,
  bundledMarkerSetIds,
  DEFAULT_MARKER_SET_ID,
  onActiveSetChange,
  registerMarkerSetForTest,
  resetActiveMarkerSetForTest,
  resolveMarkerSet,
  setActiveMarkerSetId,
  unregisterMarkerSetForTest,
  type MarkerSet,
} from "./marker-sets.js";
import { fetchActiveMarkerSetId } from "./remote-config.js";
import type { Marker } from "./types.js";

const FIXTURE_ID = "test-fixture-set";

function fixtureMarker(id: string): Marker {
  return {
    id,
    state: "Test State",
    title: `Fixture ${id}`,
    location: "Nowhere",
    county: "",
    lat: 30.0,
    lng: -92.0,
    fullText: true,
    inscription: "fixture",
    source: "test",
    era: "modern",
    year: 2000,
  };
}

function fixtureSet(): MarkerSet {
  return {
    id: FIXTURE_ID,
    name: "Fixture Set",
    topic: "tests only",
    markers: [fixtureMarker("fix-01"), fixtureMarker("fix-02")],
  };
}

afterEach(() => {
  unregisterMarkerSetForTest(FIXTURE_ID);
  resetActiveMarkerSetForTest();
});

describe("marker sets (Remote Config concept)", () => {
  it("uses active_marker_set with the current demo set as the in-app default", () => {
    expect(ACTIVE_SET_PARAM).toBe("active_marker_set");
    expect(DEFAULT_MARKER_SET_ID).toBe("gulf-south-demo");
    expect(activeMarkerSet().id).toBe(DEFAULT_MARKER_SET_ID);
    expect(activeMarkers()).toEqual(DEMO_MARKERS);
    expect(DEMO_MARKERS.length).toBeGreaterThan(0);
  });

  it("ships the Sampler plus one set per state — the fixture stays tests-only, never bundled", () => {
    const ids = bundledMarkerSetIds();
    expect(ids[0]).toBe(DEFAULT_MARKER_SET_ID);
    expect(ids).toHaveLength(51);
    expect(ids).toContain("state-mo");
    expect(ids).not.toContain(FIXTURE_ID);
  });

  it("loads the set the config names when the set ID flips", () => {
    registerMarkerSetForTest(fixtureSet());
    const set = setActiveMarkerSetId(FIXTURE_ID);
    expect(set.id).toBe(FIXTURE_ID);
    expect(activeMarkerSet().name).toBe("Fixture Set");
    expect(activeMarkers().map((m) => m.id)).toEqual(["fix-01", "fix-02"]);
  });

  it("falls back to the default set for unknown set IDs", () => {
    const set = setActiveMarkerSetId("no-such-set");
    expect(set.id).toBe(DEFAULT_MARKER_SET_ID);
    expect(activeMarkers()).toEqual(DEMO_MARKERS);
    expect(resolveMarkerSet("").id).toBe(DEFAULT_MARKER_SET_ID);
  });

  it("notifies listeners so the active-set name updates on flip", () => {
    registerMarkerSetForTest(fixtureSet());
    const seen: string[] = [];
    const off = onActiveSetChange((s) => seen.push(s.name));
    setActiveMarkerSetId(FIXTURE_ID);
    off();
    setActiveMarkerSetId(DEFAULT_MARKER_SET_ID);
    expect(seen).toEqual(["Fixture Set"]);
  });

  it("falls back to the in-app default offline (no Firebase project)", async () => {
    const fetched = await fetchActiveMarkerSetId();
    expect(fetched).toEqual({ id: DEFAULT_MARKER_SET_ID, source: "default" });
  });
});

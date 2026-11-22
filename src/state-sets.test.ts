/**
 * All 50 state sets: registration, per-marker invariants, seed fidelity,
 * default/switching behavior, and mid-session map reload through the real
 * mountMap (fake-DOM harness in the quest-select.test.ts style — the suite
 * runs in Node with no DOM library).
 */
import { afterEach, describe, expect, it } from "vitest";
import { SEED_MARKERS } from "./data/markers.js";
import { STARTING_LIT_RADIUS_KM } from "./game-config.js";
import { visibleMarkers } from "./fog.js";
import {
  activeMarkers,
  activeMarkerSet,
  bundledMarkerSetIds,
  bundledMarkerSets,
  DEFAULT_MARKER_SET_ID,
  resetActiveMarkerSetForTest,
  resolveMarkerSet,
  setActiveMarkerSetId,
  stateSetId,
} from "./marker-sets.js";
import { ALL_MARKERS, DEMO_MARKERS, getMarker } from "./markers.js";
import { emptyProgress, type GameProgress } from "./types.js";
import {
  layoutDots,
  mountMap,
  resetQuestSelectionForTest,
} from "./views/map-view.js";
import { mountPlaque } from "./views/plaque-view.js";

afterEach(() => {
  resetActiveMarkerSetForTest();
  resetQuestSelectionForTest();
});

/** Loose state bounding boxes [minLat, maxLat, minLng, maxLng]. */
const STATE_BBOX: Record<string, [number, number, number, number]> = {
  Alabama: [30.1, 35.1, -88.6, -84.8],
  Alaska: [51.0, 72.0, -180.0, -127.0],
  Arizona: [31.2, 37.1, -115.0, -109.0],
  Arkansas: [32.9, 36.6, -94.7, -89.5],
  California: [32.4, 42.1, -124.5, -114.0],
  Colorado: [36.9, 41.1, -109.2, -102.0],
  Connecticut: [40.9, 42.1, -73.8, -71.7],
  Delaware: [38.4, 39.9, -75.9, -74.9],
  Florida: [24.3, 31.1, -87.7, -79.9],
  Georgia: [30.3, 35.1, -85.7, -80.7],
  Hawaii: [18.8, 22.3, -160.3, -154.7],
  Idaho: [41.9, 49.1, -117.3, -111.0],
  Illinois: [36.9, 42.6, -91.6, -87.4],
  Indiana: [37.7, 41.8, -88.2, -84.7],
  Iowa: [40.3, 43.6, -96.6, -90.0],
  Kansas: [36.9, 40.1, -102.1, -94.5],
  Kentucky: [36.4, 39.2, -89.6, -81.9],
  Louisiana: [28.8, 33.1, -94.1, -88.7],
  Maine: [43.0, 47.6, -71.2, -66.8],
  Maryland: [37.8, 39.8, -79.6, -74.9],
  Massachusetts: [41.1, 42.9, -73.6, -69.8],
  Michigan: [41.6, 48.4, -90.5, -82.3],
  Minnesota: [43.4, 49.5, -97.3, -89.0],
  Mississippi: [30.1, 35.1, -91.7, -88.0],
  Missouri: [35.9, 40.7, -95.8, -89.0],
  Montana: [44.3, 49.1, -116.1, -104.0],
  Nebraska: [39.9, 43.1, -104.1, -95.2],
  Nevada: [34.9, 42.1, -120.1, -113.9],
  "New Hampshire": [42.6, 45.4, -72.6, -70.6],
  "New Jersey": [38.8, 41.4, -75.7, -73.8],
  "New Mexico": [31.2, 37.1, -109.1, -102.9],
  "New York": [39.9, 45.1, -79.9, -71.7],
  "North Carolina": [33.7, 36.7, -84.4, -75.3],
  "North Dakota": [45.8, 49.1, -104.1, -96.8],
  Ohio: [38.3, 42.0, -84.9, -80.4],
  Oklahoma: [33.5, 37.1, -103.1, -94.3],
  Oregon: [41.9, 46.3, -124.6, -116.3],
  Pennsylvania: [39.6, 42.4, -80.6, -74.5],
  "Rhode Island": [41.0, 42.1, -71.9, -71.0],
  "South Carolina": [32.0, 35.3, -83.4, -78.4],
  "South Dakota": [42.4, 46.0, -104.1, -96.4],
  Tennessee: [34.9, 36.7, -90.4, -81.5],
  Texas: [25.7, 36.6, -106.5, -93.4],
  Utah: [36.9, 42.0, -114.1, -109.0],
  Vermont: [42.6, 45.1, -73.5, -71.4],
  Virginia: [36.4, 39.6, -83.7, -75.1],
  Washington: [45.4, 49.1, -124.8, -116.8],
  "West Virginia": [37.1, 39.8, -82.7, -77.6],
  Wisconsin: [42.4, 47.1, -92.9, -86.7],
  Wyoming: [40.9, 45.1, -111.1, -104.0],
};

describe("state sets", () => {
  it("registers one 9-marker set per state plus the Sampler (51 bundled)", () => {
    const sets = bundledMarkerSets();
    expect(sets).toHaveLength(51);
    expect(sets[0]?.id).toBe(DEFAULT_MARKER_SET_ID);
    expect(sets[0]?.name).toBe("Gulf South Sampler");
    expect(sets[0]?.markers).toHaveLength(25);

    const states = [...new Set(SEED_MARKERS.map((m) => m.state))].sort();
    expect(states).toHaveLength(50);
    let total = 0;
    for (const state of states) {
      const set = resolveMarkerSet(stateSetId(state));
      expect(set.id).toBe(`state-${set.id.slice("state-".length)}`);
      expect(set.name).toBe(state);
      expect(set.topic).toBe(state);
      expect(set.markers).toHaveLength(9);
      for (const m of set.markers) expect(m.state).toBe(state);
      total += set.markers.length;
    }
    expect(total).toBe(450);
    // Postal IDs spot-check: Missouri is state-mo.
    expect(stateSetId("Missouri")).toBe("state-mo");
    expect(() => stateSetId("Narnia")).toThrow();
  });

  it("gives every marker an id, name, state, in-state coords, inscription, and source", () => {
    expect(Object.keys(STATE_BBOX)).toHaveLength(50);
    expect(ALL_MARKERS).toHaveLength(450);
    for (const m of ALL_MARKERS) {
      expect(m.id).toMatch(/^[a-z]{2}-\d{2}$/);
      expect(m.title.length).toBeGreaterThan(0);
      expect(STATE_BBOX[m.state]).toBeDefined();
      expect(Number.isFinite(m.lat)).toBe(true);
      expect(Number.isFinite(m.lng)).toBe(true);
      const [minLat, maxLat, minLng, maxLng] = STATE_BBOX[m.state] as [
        number, number, number, number,
      ];
      expect(m.lat as number).toBeGreaterThanOrEqual(minLat);
      expect(m.lat as number).toBeLessThanOrEqual(maxLat);
      expect(m.lng as number).toBeGreaterThanOrEqual(minLng);
      expect(m.lng as number).toBeLessThanOrEqual(maxLng);
      // Two Nebraska seeds shipped blank; the parser never fabricates
      // (quiz/story fallbacks cover them — see seeds.test.ts).
      if (m.id === "ne-04" || m.id === "ne-09") continue;
      expect(m.inscription.trim().length).toBeGreaterThan(0);
      expect(m.source).toMatch(/^https?:\/\//);
    }
  });

  it("duplicates no id and drops/invents no seed marker", () => {
    const ids = ALL_MARKERS.map((m) => m.id);
    expect(new Set(ids).size).toBe(450);
    const seedIds = [...SEED_MARKERS.map((m) => m.id)].sort();
    expect([...ids].sort()).toEqual(seedIds);
    // The state sets partition the seeds exactly.
    const acrossSets = bundledMarkerSets()
      .filter((s) => s.id !== DEFAULT_MARKER_SET_ID)
      .flatMap((s) => s.markers.map((m) => m.id))
      .sort();
    expect(acrossSets).toEqual(seedIds);
    expect(bundledMarkerSetIds()).toHaveLength(51);
  });

  it("keeps the Sampler default and loads Missouri's 9 through activeMarkers()", () => {
    expect(DEFAULT_MARKER_SET_ID).toBe("gulf-south-demo");
    expect(activeMarkerSet().id).toBe("gulf-south-demo");
    expect(activeMarkers()).toEqual(DEMO_MARKERS);
    const set = setActiveMarkerSetId("state-mo");
    expect(set.name).toBe("Missouri");
    const markers = activeMarkers();
    expect(markers).toHaveLength(9);
    for (const m of markers) {
      expect(m.state).toBe("Missouri");
      expect(m.id).toMatch(/^mo-/);
    }
    expect(resolveMarkerSet("state-mo").markers.map((m) => m.id).sort()).toEqual(
      markers.map((m) => m.id).sort(),
    );
  });
});

type Listener = (e: never) => void;

interface StubEl {
  listeners: Map<string, Listener[]>;
  addEventListener: (type: string, fn: Listener) => void;
  removeEventListener: (type: string, fn: Listener) => void;
  fire: (type: string, e?: never) => void;
  [key: string]: unknown;
}

function stubEl(over: Record<string, unknown> = {}): StubEl {
  const listeners = new Map<string, Listener[]>();
  return {
    listeners,
    addEventListener: (type: string, fn: Listener) => {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    },
    removeEventListener: (type: string, fn: Listener) => {
      listeners.set(
        type,
        (listeners.get(type) ?? []).filter((f) => f !== fn),
      );
    },
    fire: (type: string, e?: never) => {
      for (const fn of [...(listeners.get(type) ?? [])]) fn(e as never);
    },
    ...over,
  };
}

function noopCtx(): CanvasRenderingContext2D {
  const gradient = { addColorStop: () => {} };
  return new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === "canvas") return {};
        return (..._args: unknown[]) =>
          typeof prop === "string" && prop.startsWith("create") ? gradient : undefined;
      },
      set() {
        return true;
      },
    },
  ) as unknown as CanvasRenderingContext2D;
}

interface SwitchHarness {
  setLabel: () => string;
  rootHtml: () => string;
  questsHtml: () => string;
  questMarkerIds: () => string[];
  dots: () => { id: string; x: number; y: number }[];
  switchTo: (id: string) => void;
  cleanup: () => void;
}

function mountMapWithSetFakes(): SwitchHarness {
  const ctx = noopCtx();
  const g = globalThis as unknown as Record<string, unknown>;
  const prevWindow = g.window;
  const prevDocument = g.document;
  const prevRO = g.ResizeObserver;
  const prevRAF = g.requestAnimationFrame;
  const prevCAF = g.cancelAnimationFrame;
  const viewport: Record<string, unknown> & {
    scrollY: number;
    innerHeight: number;
    scrollBy: (o: { top: number }) => void;
    devicePixelRatio: number;
  } = {
    scrollY: 0,
    innerHeight: 700,
    scrollBy(o: { top: number }): void {
      viewport.scrollY += o.top;
    },
    devicePixelRatio: 1,
  };
  g.window = viewport;
  g.document = {
    createElement: (tag: string) =>
      tag === "canvas"
        ? { width: 0, height: 0, getContext: () => ctx }
        : stubEl({}),
  };
  g.ResizeObserver = class {
    observe(): void {}
    disconnect(): void {}
  };
  g.requestAnimationFrame = (): number => 0;
  g.cancelAnimationFrame = () => {};

  const stage = stubEl({
    clientWidth: 390,
    clientHeight: 460,
    isConnected: true,
    getBoundingClientRect: () => ({ top: 250, bottom: 710 }),
  });
  const canvas = stubEl({
    width: 0,
    height: 0,
    style: {},
    getContext: () => ctx,
    setPointerCapture: () => {},
    getBoundingClientRect: () => ({
      left: 0, top: 0, right: 390, bottom: 460, x: 0, y: 0, width: 390, height: 460,
    }),
  });
  const drawer = stubEl({ hidden: true, innerHTML: "", querySelector: () => null });
  const questsEl = stubEl({ innerHTML: "" });
  const setLabel = stubEl({ innerHTML: "" });
  const picker = stubEl({ value: DEFAULT_MARKER_SET_ID });
  const bySelector: Record<string, StubEl> = {
    "#map-stage": stage,
    "#map-canvas": canvas,
    "#drawer": drawer,
    "#quests": questsEl,
    "#change-start": stubEl({}),
    "#zoom-in": stubEl({}),
    "#zoom-out": stubEl({}),
    "#zoom-us": stubEl({}),
    "#zoom-torch": stubEl({}),
    "#active-set": setLabel,
    "#set-picker": picker,
  };
  const root = stubEl({
    innerHTML: "",
    querySelector: (sel: string) => bySelector[sel] ?? null,
    querySelectorAll: () => [],
    classList: { add: () => {}, remove: () => {} },
  });

  const home = getMarker("mo-01");
  if (!home || home.lat === null || home.lng === null) {
    throw new Error("fixture marker needs coordinates");
  }
  const progress: GameProgress = {
    ...emptyProgress(),
    hometown: { label: "Test Home, MO", lat: home.lat, lng: home.lng },
    lit: [
      { lat: home.lat, lng: home.lng, radiusKm: STARTING_LIT_RADIUS_KM, reason: "home" },
      { lat: 38.5, lng: -92.5, radiusKm: 3000, reason: "probe" },
    ],
  };
  let saved = progress;
  const unmount = mountMap(root as unknown as HTMLElement, progress, {
    go: () => {},
    play: () => {},
    changeHome: () => {},
    save: (p: GameProgress) => {
      saved = p;
      return Promise.resolve();
    },
  });

  return {
    setLabel: () => setLabel.innerHTML as string,
    rootHtml: () => root.innerHTML as string,
    questsHtml: () => questsEl.innerHTML as string,
    questMarkerIds: () => saved.quests.flatMap((q) => q.markerIds),
    dots: () =>
      (viewport as unknown as { __ptMap?: { dots: { id: string; x: number; y: number }[] } })
        .__ptMap?.dots ?? [],
    switchTo: (id: string) => {
      picker.value = id;
      picker.fire("change");
    },
    cleanup: () => {
      unmount();
      g.window = prevWindow;
      g.document = prevDocument;
      g.ResizeObserver = prevRO;
      g.requestAnimationFrame = prevRAF;
      g.cancelAnimationFrame = prevCAF;
    },
  };
}

describe("switching sets mid-session", () => {
  it("reloads the map, quest list, and plaque views for the new set", () => {
    const h = mountMapWithSetFakes();
    try {
      // Mounted on the default Sampler: quests reference only Gulf South ids.
      expect(activeMarkerSet().id).toBe(DEFAULT_MARKER_SET_ID);
      expect(h.rootHtml()).toContain("Missouri");
      const beforeIds = h.questMarkerIds();
      expect(beforeIds.length).toBeGreaterThan(0);
      for (const id of beforeIds) {
        expect(["la-", "ms-", "al-"].some((p) => id.startsWith(p))).toBe(true);
      }

      h.switchTo("state-mo");

      expect(activeMarkerSet().id).toBe("state-mo");
      expect(activeMarkers()).toHaveLength(9);
      expect(h.setLabel()).toContain("Missouri");
      // Quest list regenerated: Missouri's 9 share no era+theme triple, so
      // the mechanics yield zero chains and the empty message stands where
      // the Sampler's cards were — the list reloaded, not lingered.
      expect(h.questMarkerIds()).toHaveLength(0);
      expect(h.questsHtml()).toContain("No quest threads");
      // Map dots reloaded for Missouri only (viewport-independent core).
      const progress: GameProgress = {
        ...emptyProgress(),
        lit: [{ lat: 38.5, lng: -92.5, radiusKm: 3000, reason: "probe" }],
      };
      expect(layoutDots(visibleMarkers(activeMarkers(), progress))).toHaveLength(9);
      // …and every dot actually drawn comes from Missouri.
      expect(h.dots().length).toBeGreaterThan(0);
      for (const d of h.dots()) expect(d.id.startsWith("mo-")).toBe(true);

      // A second switch rebuilds a non-empty quest list for the new set.
      h.switchTo("state-ar");
      expect(activeMarkerSet().id).toBe("state-ar");
      expect(h.setLabel()).toContain("Arkansas");
      const arIds = h.questMarkerIds();
      expect(arIds.length).toBeGreaterThan(0);
      for (const id of arIds) expect(id.startsWith("ar-")).toBe(true);
      expect(h.questsHtml()).toContain("data-quest-id");

      // Plaque view renders the new set's marker.
      const marker = getMarker("mo-01");
      if (!marker) throw new Error("missing mo-01");
      const proot = stubEl({
        innerHTML: "",
        querySelector: (sel: string) =>
          sel === "#plaque-back" || sel === "#plaque-play" ? stubEl({}) : null,
      });
      mountPlaque(proot as unknown as HTMLElement, marker, () => {}, () => {});
      const html = proot.innerHTML as string;
      // Titles render HTML-escaped; match on escaping-proof fragments.
      expect(html).toContain("Pony Express");
      expect(html).toContain("St. Joseph");
      expect(html).toContain("Missouri");
    } finally {
      h.cleanup();
    }
  });
});

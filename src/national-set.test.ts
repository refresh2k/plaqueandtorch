/**
 * The one national set: per-marker invariants, seed fidelity, playable
 * spawns anywhere, no set picker in the map header, and Sampler-era saved
 * progress carrying over — through the real mountMap/mountCollection
 * (fake-DOM harness in the quest-select.test.ts style — the suite runs in
 * Node with no DOM library).
 */
import { describe, expect, it } from "vitest";
import { SEED_MARKERS } from "./data/markers.js";
import { homeLitCircle, visibleMarkers } from "./fog.js";
import {
  activeMarkers,
  activeMarkerSet,
  DEFAULT_MARKER_SET_ID,
  resolveMarkerSet,
  statePostal,
} from "./marker-sets.js";
import { ALL_MARKERS, getMarker } from "./markers.js";
import { emptyProgress, type GameProgress } from "./types.js";
import { mountCollection } from "./views/collection-view.js";
import {
  layoutDots,
  mountMap,
  resetQuestSelectionForTest,
} from "./views/map-view.js";
import { mountPlaque } from "./views/plaque-view.js";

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

describe("national set contents", () => {
  it("holds 50 states x 9 markers with in-state coords, inscriptions, and sources", () => {
    expect(Object.keys(STATE_BBOX)).toHaveLength(50);
    expect(ALL_MARKERS).toHaveLength(450);
    expect(activeMarkers()).toHaveLength(450);
    const states = [...new Set(SEED_MARKERS.map((m) => m.state))].sort();
    expect(states).toHaveLength(50);
    for (const state of states) {
      expect(activeMarkers().filter((m) => m.state === state)).toHaveLength(9);
    }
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
    // Postal spot-check: Missouri is mo.
    expect(statePostal("Missouri")).toBe("mo");
    expect(() => statePostal("Narnia")).toThrow();
  });

  it("duplicates no id and drops/invents no seed marker", () => {
    const ids = activeMarkers().map((m) => m.id);
    expect(new Set(ids).size).toBe(450);
    const seedIds = [...SEED_MARKERS.map((m) => m.id)].sort();
    expect([...ids].sort()).toEqual(seedIds);
    expect(activeMarkerSet().id).toBe(DEFAULT_MARKER_SET_ID);
    expect(resolveMarkerSet("state-mo").id).toBe(DEFAULT_MARKER_SET_ID);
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

interface MapHarness {
  rootHtml: () => string;
  questsHtml: () => string;
  questMarkerIds: () => string[];
  dots: () => { id: string; x: number; y: number }[];
  cleanup: () => void;
}

function mountMapWithFakes(progress: GameProgress): MapHarness {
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
  const bySelector: Record<string, StubEl> = {
    "#map-stage": stage,
    "#map-canvas": canvas,
    "#drawer": drawer,
    "#quests": questsEl,
    "#zoom-in": stubEl({}),
    "#zoom-out": stubEl({}),
    "#zoom-us": stubEl({}),
    "#zoom-torch": stubEl({}),
  };
  const root = stubEl({
    innerHTML: "",
    querySelector: (sel: string) => bySelector[sel] ?? null,
    querySelectorAll: () => [],
    classList: { add: () => {}, remove: () => {} },
  });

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
    rootHtml: () => root.innerHTML as string,
    questsHtml: () => questsEl.innerHTML as string,
    questMarkerIds: () => saved.quests.flatMap((q) => q.markerIds),
    dots: () =>
      (viewport as unknown as { __ptMap?: { dots: { id: string; x: number; y: number }[] } })
        .__ptMap?.dots ?? [],
    cleanup: () => {
      unmount();
      resetQuestSelectionForTest();
      g.window = prevWindow;
      g.document = prevDocument;
      g.ResizeObserver = prevRO;
      g.requestAnimationFrame = prevRAF;
      g.cancelAnimationFrame = prevCAF;
    },
  };
}

/** Fresh-spawn progress through the real home-circle rule. */
function spawnProgress(label: string, lat: number, lng: number): GameProgress {
  return {
    ...emptyProgress(),
    hometown: { label, lat, lng },
    lit: [homeLitCircle(lat, lng, activeMarkers())],
  };
}

describe("one set on the map", () => {
  it("renders no set picker or set wording, with totals against 450", () => {
    const h = mountMapWithFakes(spawnProgress("Fort Worth, TX", 32.7813, -97.3466));
    try {
      const html = h.rootHtml();
      expect(html).not.toContain("set-picker");
      expect(html).not.toContain("Marker set");
      expect(html).not.toContain("marker set");
      expect(html).not.toContain("active-set");
      expect(html).not.toContain("Gulf South Sampler");
      expect(html).toContain("Starting point: Fort Worth, TX");
      expect(html).toContain("0/450 markers");
      expect(html).toContain("United States");
      // The progress block stacks one fact per line.
      expect(html).toContain("Starting point: Fort Worth, TX</p>");
      expect(html).toContain("map uncovered</p>");
      // The legend symbols match the canvas pins.
      expect(html).toContain(">Open<");
      expect(html).toContain("Heard about");
      expect(html).toContain(">Conquered<");
      expect(html).toContain("dot--cluster");
      expect(html).toContain("legend-star");
      expect(html).not.toContain(">open marker<");
    } finally {
      h.cleanup();
    }
  });

  it("lights at least one waypoint from a Fort Worth spawn", () => {
    const h = mountMapWithFakes(spawnProgress("Fort Worth, TX", 32.7813, -97.3466));
    try {
      const progress = spawnProgress("Fort Worth, TX", 32.7813, -97.3466);
      const visible = visibleMarkers(activeMarkers(), progress);
      expect(visible.length).toBeGreaterThanOrEqual(1);
      // …and every dot actually drawn comes from the lit set.
      expect(h.dots().length).toBeGreaterThanOrEqual(1);
      const litIds = new Set(visible.map((m) => m.id));
      for (const d of h.dots()) expect(litIds.has(d.id)).toBe(true);
    } finally {
      h.cleanup();
    }
  });

  it("still lights the nearby markers from a Lafayette spawn", () => {
    const h = mountMapWithFakes(spawnProgress("Lafayette, LA", 30.2241, -92.0198));
    try {
      const progress = spawnProgress("Lafayette, LA", 30.2241, -92.0198);
      const visible = visibleMarkers(activeMarkers(), progress);
      expect(visible.length).toBeGreaterThanOrEqual(5);
      // Drawn dots include the nearby Louisiana markers.
      const drawn = h.dots().map((d) => d.id);
      expect(drawn.length).toBeGreaterThanOrEqual(5);
      expect(drawn).toContain("la-01");
      // …and the quest list builds chains from them.
      expect(h.questsHtml()).toContain("data-quest-id");
    } finally {
      h.cleanup();
    }
  });

  it("loads Sampler-era saved progress with conquered markers intact", () => {
    const progress: GameProgress = {
      ...spawnProgress("Lafayette, LA", 30.2241, -92.0198),
      conquered: ["la-01", "la-02"],
      conquers: 2,
    };
    const h = mountMapWithFakes(progress);
    try {
      // No reset, no migration: the old conquests stand, totals read national.
      expect(h.questMarkerIds().length).toBeGreaterThanOrEqual(0);
      expect(h.rootHtml()).toContain("2/450 markers");
      expect(h.rootHtml()).not.toContain("set-picker");
    } finally {
      h.cleanup();
    }

    // The collection shelf carries the same conquests over, with no set language.
    const proot = stubEl({
      innerHTML: "",
      querySelector: (sel: string) => (sel === "#coll-reset" ? stubEl({}) : null),
      querySelectorAll: () => [],
    });
    mountCollection(proot as unknown as HTMLElement, progress, () => {}, () => {});
    const html = proot.innerHTML as string;
    expect(html).toContain("United States: 2/450 markers.");
    // The per-marker list is gone; the conquest count carries the total.
    expect(html).toContain("<b>2</b><span>markers</span>");
    expect(html).not.toContain("Marker set");
    expect(html).not.toContain("set-picker");
  });

  it("renders any state's marker in the plaque view", () => {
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
    expect(layoutDots(visibleMarkers(activeMarkers(), {
      ...emptyProgress(),
      lit: [{ lat: 38.5, lng: -92.5, radiusKm: 8000, reason: "probe" }],
    }))).toHaveLength(450);
  });
});

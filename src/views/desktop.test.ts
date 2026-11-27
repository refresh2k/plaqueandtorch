/**
 * Desktop (>=1024px) phase-rendering: the shared stage + rail shell, the
 * viewport gate, and each phase's desktop composition (runner in the stage,
 * quiz in the rail, marker detail docked in the rail). Follows the
 * codebase's fake-node patterns — no DOM library.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STARTING_LIT_RADIUS_KM } from "../game-config.js";
import { DEMO_MARKERS, getMarker } from "../markers.js";
import { buildQuizLocally } from "../quiz.js";
import { emptyProgress, type GameProgress, type Marker } from "../types.js";
import { escapeHtml } from "./common.js";
import { applyConquer, mountConquered } from "./conquered-view.js";
import {
  DESKTOP_MIN_WIDTH,
  desktopShellHtml,
  isDesktopViewport,
} from "./desktop.js";
import { gameDesktopHtml } from "./game-view.js";
import { dockedDetailHtml, mountMap, resetQuestSelectionForTest } from "./map-view.js";
import { mountQuiz, quizStageHtml } from "./quiz-view.js";

type Listener = (e: never) => void;

interface StubEl {
  listeners: Map<string, Listener[]>;
  addEventListener: (type: string, fn: Listener) => void;
  removeEventListener: (type: string, fn: Listener) => void;
  fire: (type: string, e: never) => void;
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
    fire: (type: string, e: never) => {
      for (const fn of [...(listeners.get(type) ?? [])]) fn(e);
    },
    ...over,
  };
}

/** Fake click target landing on a marker row inside a quest card. */
function markerTarget(qid: string, mid: string): unknown {
  return {
    closest: (sel: string) =>
      sel === "li[data-marker-id]"
        ? { getAttribute: () => mid }
        : sel === "[data-quest-id]"
          ? { getAttribute: () => qid }
          : null,
  };
}

describe("isDesktopViewport", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is false with no window at all", () => {
    expect(isDesktopViewport()).toBe(false);
  });

  it("follows the desktop media query when matchMedia exists", () => {
    vi.stubGlobal("window", {
      matchMedia: (q: string) => ({
        matches: q === `(min-width: ${DESKTOP_MIN_WIDTH}px)`,
      }),
    });
    expect(DESKTOP_MIN_WIDTH).toBe(1024);
    expect(isDesktopViewport()).toBe(true);
  });

  it("is false below the breakpoint", () => {
    vi.stubGlobal("window", { matchMedia: () => ({ matches: false }) });
    expect(isDesktopViewport()).toBe(false);
  });

  it("falls back to innerWidth without matchMedia", () => {
    vi.stubGlobal("window", { innerWidth: 1534 });
    expect(isDesktopViewport()).toBe(true);
    vi.stubGlobal("window", { innerWidth: 800 });
    expect(isDesktopViewport()).toBe(false);
  });

  it("is false with a bare stub window", () => {
    vi.stubGlobal("window", {});
    expect(isDesktopViewport()).toBe(false);
  });
});

describe("desktopShellHtml", () => {
  it("places the stage before the rail with both contents", () => {
    const html = desktopShellHtml("<canvas></canvas>", "<ol></ol>", "dt-map");
    expect(html).toContain('class="dt-shell dt-map"');
    const stageAt = html.indexOf('class="dt-stage"');
    const railAt = html.indexOf('class="dt-rail"');
    expect(stageAt).toBeGreaterThan(-1);
    expect(railAt).toBeGreaterThan(stageAt);
    expect(html.indexOf("<canvas></canvas>")).toBeGreaterThan(stageAt);
    expect(html.indexOf("<canvas></canvas>")).toBeLessThan(railAt);
    expect(html.indexOf("<ol></ol>")).toBeGreaterThan(railAt);
  });

  it("omits the extra class when none is given", () => {
    expect(desktopShellHtml("s", "r")).toContain('class="dt-shell"');
  });
});

describe("dockedDetailHtml (marker detail docked in the rail)", () => {
  const marker = DEMO_MARKERS[0] as Marker;

  it("carries title, status, plaque summary, action, and prev/next", () => {
    const html = dockedDetailHtml({
      marker,
      status: "open",
      subLine: "Lafayette, LA · Antebellum",
      done: false,
      summary: "A <b>bold</b> marker by the road.",
    });
    expect(html).toContain(escapeHtml(marker.title));
    expect(html).toContain("drawer-status--open");
    expect(html).toContain(">Open<");
    expect(html).toContain("Lafayette, LA · Antebellum");
    // The plaque summary ships escaped.
    expect(html).toContain("drawer-summary");
    expect(html).toContain("A &lt;b&gt;bold&lt;/b&gt; marker by the road.");
    expect(html).toContain('id="rail-back"');
    expect(html).toContain('id="drawer-play"');
    expect(html).toContain("Light Torch · Read the Plaque");
    expect(html).toContain('id="drawer-prev"');
    expect(html).toContain('id="drawer-next"');
  });

  it("drops the action for a conquered marker", () => {
    const html = dockedDetailHtml({
      marker,
      status: "conquered",
      subLine: "Lafayette, LA",
      done: true,
      summary: "Done.",
    });
    expect(html).toContain("drawer-status--conquered");
    expect(html).toContain('id="drawer-prev"');
    expect(html).toContain('id="drawer-next"');
    expect(html).not.toContain('id="drawer-play"');
    expect(html).toContain("Conquered — the torch stays lit.");
  });
});

describe("gameDesktopHtml (runner in the stage)", () => {
  it("renders the canvas in the stage and story + live status in the rail", () => {
    const marker = DEMO_MARKERS[0] as Marker;
    const html = gameDesktopHtml({
      marker,
      story: {
        text: "The full story text, told in full.",
        wordCount: 7,
        source: "on_device",
        modelNote: "local fallback",
      },
      passPct: 85,
    });
    expect(html).toContain('id="game-panel"');
    const stageAt = html.indexOf('class="dt-stage"');
    const railAt = html.indexOf('class="dt-rail"');
    expect(stageAt).toBeGreaterThan(-1);
    expect(railAt).toBeGreaterThan(stageAt);
    // The runner canvas sits in the stage frame.
    const canvasAt = html.indexOf('id="game-canvas"');
    expect(canvasAt).toBeGreaterThan(stageAt);
    expect(canvasAt).toBeLessThan(railAt);
    // Head, live status, story, and buttons live in the rail.
    for (const id of [
      "game-sub",
      "game-clock",
      "game-stars",
      "run-story-text",
      "narr-line",
      "game-quit",
      "game-retry",
    ]) {
      expect(html.indexOf(`id="${id}"`)).toBeGreaterThan(railAt);
    }
    // The jump hint overlays the stage canvas, not the rail.
    const hintAt = html.indexOf('id="game-hint"');
    expect(hintAt).toBeGreaterThan(stageAt);
    expect(hintAt).toBeLessThan(railAt);
    expect(html).toContain("game-hint-overlay");
    expect(html).toContain("The full story text, told in full.");
    expect(html).toContain(escapeHtml(marker.title));
  });
});

describe("quizStageHtml (run end state held in the stage)", () => {
  const marker = DEMO_MARKERS[0] as Marker;

  it("shows the finished score snapshot", () => {
    const html = quizStageHtml(marker, {
      collected: 17,
      total: 20,
      passPct: 85,
      timeS: 24.3,
      attempt: 1,
    });
    expect(html).toContain("run-recap");
    expect(html).toContain(escapeHtml(marker.title));
    expect(html).toContain("★ 17/20");
    expect(html).toContain("85% to pass");
    expect(html).toContain("Attempt 2");
    expect(html).toContain("24.3s");
  });

  it("falls back to the marker head without a snapshot", () => {
    const html = quizStageHtml(marker);
    expect(html).toContain(escapeHtml(marker.title));
    expect(html).toContain("Answer both questions to conquer.");
    expect(html).not.toContain("★");
  });
});

function wideWindow(wide: boolean): void {
  vi.stubGlobal("window", { matchMedia: () => ({ matches: wide }) });
}

describe("mountQuiz desktop composition", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function mountQuizAt(wide: boolean): { html: string; classes: string[] } {
    wideWindow(wide);
    const classes: string[] = [];
    let html = "";
    const root = {
      set innerHTML(v: string) {
        html = v;
      },
      get innerHTML(): string {
        return html;
      },
      querySelector: (sel: string): unknown => {
        if (sel === "#quiz-error") return { textContent: "" };
        if (sel === "#quiz-submit") return stubEl({});
        return null;
      },
      querySelectorAll: (): unknown[] => [],
      classList: {
        add: (c: string) => {
          classes.push(c);
        },
        remove: () => {},
      },
    };
    const marker = DEMO_MARKERS[0] as Marker;
    mountQuiz(
      root as unknown as HTMLElement,
      marker,
      buildQuizLocally(marker, { attempt: 0, salt: "s" }),
      () => {},
      () => {},
      { recap: { collected: 17, total: 20, passPct: 85, timeS: 24.3, attempt: 0 } },
    );
    return { html, classes };
  }

  it("renders the quiz in the rail and the run end state in the stage", () => {
    const { html, classes } = mountQuizAt(true);
    expect(classes).toContain("view-dt");
    expect(html).toContain('class="dt-shell dt-quiz"');
    const stageAt = html.indexOf('class="dt-stage"');
    const railAt = html.indexOf('class="dt-rail"');
    expect(stageAt).toBeGreaterThan(-1);
    expect(railAt).toBeGreaterThan(stageAt);
    // Stage holds the finished run…
    expect(html.indexOf("run-recap")).toBeGreaterThan(stageAt);
    expect(html.indexOf("★ 17/20")).toBeGreaterThan(stageAt);
    expect(html.indexOf("★ 17/20")).toBeLessThan(railAt);
    // …while answering happens in the rail.
    expect(html.indexOf("quiz-q")).toBeGreaterThan(railAt);
    expect(html.indexOf('id="quiz-submit"')).toBeGreaterThan(railAt);
    expect(html.indexOf('id="quiz-error"')).toBeGreaterThan(railAt);
    // The conquer line reads as a full sentence naming the marker.
    expect(html).toContain("Answer both questions about");
    expect(html).not.toContain("both questions correct to conquer");
  });

  it("stays a single panel below 1024px", () => {
    const { html, classes } = mountQuizAt(false);
    expect(classes).not.toContain("view-dt");
    expect(html).toContain('class="panel"');
    expect(html).toContain("quiz-q");
    expect(html).toContain('id="quiz-submit"');
    expect(html).toContain("Answer both questions about");
    expect(html).not.toContain("both questions correct to conquer");
    expect(html).not.toContain("dt-shell");
    // The recap never leaks into the mobile composition.
    expect(html).not.toContain("★ 17/20");
  });
});

describe("mountConquered desktop composition", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function mountConqueredAt(wide: boolean): {
    html: string;
    classes: string[];
    goes: string[];
    mapBtn: StubEl;
    collBtn: StubEl;
  } {
    wideWindow(wide);
    const classes: string[] = [];
    let html = "";
    const mapBtn = stubEl({});
    const collBtn = stubEl({});
    const root = {
      set innerHTML(v: string) {
        html = v;
      },
      get innerHTML(): string {
        return html;
      },
      querySelector: (sel: string): unknown => {
        if (sel === "#cq-map") return mapBtn;
        if (sel === "#cq-coll") return collBtn;
        return null;
      },
      classList: {
        add: (c: string) => {
          classes.push(c);
        },
        remove: () => {},
      },
    };
    const marker = DEMO_MARKERS[0] as Marker;
    const result = applyConquer(emptyProgress(), marker);
    const goes: string[] = [];
    mountConquered(
      root as unknown as HTMLElement,
      marker,
      result,
      (r: "map" | "collection") => {
        goes.push(r);
      },
    );
    return { html, classes, goes, mapBtn, collBtn };
  }

  it("holds the hero in the stage and the result + actions in the rail", () => {
    const h = mountConqueredAt(true);
    expect(h.classes).toContain("view-dt");
    expect(h.html).toContain('class="dt-shell dt-conquered"');
    const stageAt = h.html.indexOf('class="dt-stage"');
    const railAt = h.html.indexOf('class="dt-rail"');
    expect(stageAt).toBeGreaterThan(-1);
    expect(railAt).toBeGreaterThan(stageAt);
    const heroAt = h.html.indexOf("conquer-hero");
    expect(heroAt).toBeGreaterThan(stageAt);
    expect(heroAt).toBeLessThan(railAt);
    expect(h.html.indexOf('id="cq-map"')).toBeGreaterThan(railAt);
    expect(h.html.indexOf('id="cq-coll"')).toBeGreaterThan(railAt);
    expect(h.html).toContain("Conquered:");
    // Both next actions still fire.
    h.mapBtn.fire("click", {} as never);
    h.collBtn.fire("click", {} as never);
    expect(h.goes).toEqual(["map", "collection"]);
  });

  it("stays a single panel below 1024px", () => {
    const h = mountConqueredAt(false);
    expect(h.classes).not.toContain("view-dt");
    expect(h.html).toContain("conquer-flash");
    expect(h.html).not.toContain("dt-shell");
    h.mapBtn.fire("click", {} as never);
    expect(h.goes).toEqual(["map"]);
  });
});

/**
 * Mount-level map composition through the real mountMap, driven with
 * minimal fakes (Node, no DOM library). The canvas context is a Proxy
 * that swallows every call, like the quest-selection suite's.
 */
interface MapHarness {
  html: () => string;
  classes: () => string[];
  clickMarker: (qid: string, mid: string) => void;
  quests: () => GameProgress["quests"];
  detailHtml: () => string;
  detailHidden: () => boolean;
  questsHidden: () => boolean;
  clickDetail: (sel: string) => void;
  plays: () => string[];
  cleanup: () => void;
}

function mountMapAt(wide: boolean): MapHarness {
  const gradient = { addColorStop: () => {} };
  const ctx = new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === "canvas") return {};
        return (..._args: unknown[]) =>
          typeof prop === "string" && prop.startsWith("create")
            ? gradient
            : undefined;
      },
      set() {
        return true;
      },
    },
  ) as unknown as CanvasRenderingContext2D;

  const g = globalThis as unknown as Record<string, unknown>;
  const prevWindow = g.window;
  const prevDocument = g.document;
  const prevRO = g.ResizeObserver;
  const prevRAF = g.requestAnimationFrame;
  const prevCAF = g.cancelAnimationFrame;
  const viewport: Record<string, unknown> = {
    scrollY: 0,
    innerHeight: 847,
    scrollBy: () => {},
    devicePixelRatio: 1,
  };
  if (wide) {
    viewport.matchMedia = (q: string) => ({
      matches: q === `(min-width: ${DESKTOP_MIN_WIDTH}px)`,
    });
  }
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

  const stageW = wide ? 830 : 390;
  const stageH = wide ? 672 : 460;
  const stage = stubEl({
    clientWidth: stageW,
    clientHeight: stageH,
    isConnected: true,
    getBoundingClientRect: () => ({ top: 120, bottom: 120 + stageH }),
  });
  const canvas = stubEl({
    width: 0,
    height: 0,
    style: {},
    getContext: () => ctx,
    setPointerCapture: () => {},
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      right: stageW,
      bottom: stageH,
      x: 0,
      y: 0,
      width: stageW,
      height: stageH,
    }),
  });
  // The detail host: the docked rail container on desktop, the floating
  // drawer on mobile. Same control ids either way.
  let detailHtml = "";
  const freshButtons = (): Record<string, StubEl> => ({
    "#drawer-x": stubEl({}),
    "#drawer-prev": stubEl({}),
    "#drawer-next": stubEl({}),
    "#drawer-play": stubEl({}),
    "#rail-back": stubEl({}),
  });
  let buttons = freshButtons();
  const card = stubEl({
    getBoundingClientRect: () => ({ top: 300, bottom: 490 }),
  });
  const detailHost = stubEl({
    hidden: true,
    querySelector: (sel: string) => {
      if (sel === ".drawer-card") return card;
      return buttons[sel] ?? null;
    },
  });
  Object.defineProperty(detailHost, "innerHTML", {
    get: () => detailHtml,
    set: (v: string) => {
      detailHtml = v;
      buttons = freshButtons();
    },
  });
  const railQuests = stubEl({ hidden: false, innerHTML: "" });
  const questsEl = stubEl({ innerHTML: "" });
  const bySelector: Record<string, StubEl> = {
    "#map-stage": stage,
    "#map-canvas": canvas,
    "#quests": questsEl,
    "#zoom-in": stubEl({}),
    "#zoom-out": stubEl({}),
    "#zoom-us": stubEl({}),
    "#zoom-torch": stubEl({}),
  };
  if (wide) {
    bySelector["#rail-detail"] = detailHost;
    bySelector["#rail-quests"] = railQuests;
  } else {
    bySelector["#drawer"] = detailHost;
  }
  let rootHtml = "";
  const classes: string[] = [];
  const root = stubEl({
    innerHTML: "",
    querySelector: (sel: string) => bySelector[sel] ?? null,
    querySelectorAll: () => [],
    classList: {
      add: (c: string) => {
        classes.push(c);
      },
      remove: () => {},
    },
  });
  Object.defineProperty(root, "innerHTML", {
    get: () => rootHtml,
    set: (v: string) => {
      rootHtml = v;
    },
  });

  const home = DEMO_MARKERS[0] as Marker;
  if (home.lat === null || home.lng === null) {
    throw new Error("fixture marker needs coordinates");
  }
  const progress: GameProgress = {
    ...emptyProgress(),
    hometown: { label: "Test Home", lat: home.lat, lng: home.lng },
    lit: [
      { lat: home.lat, lng: home.lng, radiusKm: STARTING_LIT_RADIUS_KM, reason: "home" },
      { lat: 32.0, lng: -90.0, radiusKm: 3000, reason: "probe" },
    ],
    quests: [
      {
        id: "cloud-cached",
        name: "Cached",
        theme: "test",
        markerIds: [],
        summary: "cached",
        origin: "cloud",
        completedAt: null,
      },
    ],
  };
  let saved = progress;
  const plays: string[] = [];
  const unmount = mountMap(root as unknown as HTMLElement, progress, {
    go: () => {},
    play: (m: Marker) => {
      plays.push(m.id);
    },
    changeHome: () => {},
    save: (p: GameProgress) => {
      saved = p;
      return Promise.resolve();
    },
  });

  return {
    html: () => rootHtml,
    classes: () => classes,
    clickMarker: (qid: string, mid: string) => {
      questsEl.fire("click", { target: markerTarget(qid, mid) } as never);
    },
    quests: () => saved.quests,
    detailHtml: () => detailHtml,
    detailHidden: () => detailHost.hidden as boolean,
    questsHidden: () => (wide ? (railQuests.hidden as boolean) : false),
    clickDetail: (sel: string) => {
      buttons[sel]?.fire("click", {} as never);
    },
    plays: () => plays,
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

describe("mountMap desktop composition", () => {
  const harnesses: MapHarness[] = [];
  beforeEach(() => {
    resetQuestSelectionForTest();
  });
  afterEach(() => {
    while (harnesses.length > 0) harnesses.pop()!.cleanup();
  });

  function mounted(wide: boolean): MapHarness {
    const h = mountMapAt(wide);
    harnesses.push(h);
    return h;
  }

  it("renders the map stage + quest rail with no floating card", () => {
    const h = mounted(true);
    expect(h.classes()).toContain("view-dt");
    expect(h.classes()).toContain("view-map");
    expect(h.html()).toContain('class="dt-shell dt-map"');
    const stageAt = h.html().indexOf('class="dt-stage"');
    const railAt = h.html().indexOf('class="dt-rail"');
    expect(stageAt).toBeGreaterThan(-1);
    expect(railAt).toBeGreaterThan(stageAt);
    // The fog map fills the stage…
    expect(h.html().indexOf('id="map-canvas"')).toBeGreaterThan(stageAt);
    expect(h.html().indexOf('id="map-canvas"')).toBeLessThan(railAt);
    // …the quest chain fills the rail, and no drawer floats over the map.
    expect(h.html().indexOf('id="quests"')).toBeGreaterThan(railAt);
    expect(h.html().indexOf('id="rail-detail"')).toBeGreaterThan(railAt);
    expect(h.html()).not.toContain('id="drawer"');
  });

  it("docks the marker detail into the rail, replacing the quest list", () => {
    const h = mounted(true);
    const q = h.quests().find((x) => x.markerIds.length > 0);
    if (!q || !q.markerIds[0]) throw new Error("fixture needs a quest");
    const mid = q.markerIds[0];
    const marker = getMarker(mid);
    if (!marker) throw new Error("fixture quest needs a real marker");

    h.clickMarker(q.id, mid);
    const html = h.detailHtml();
    expect(html).toContain(escapeHtml(marker.title));
    expect(html).toContain("drawer-summary");
    expect(html).toContain('id="rail-back"');
    expect(html).toContain('id="drawer-play"');
    expect(html).toContain("Light Torch · Read the Plaque");
    expect(html).toContain('id="drawer-prev"');
    expect(html).toContain('id="drawer-next"');
    expect(h.detailHidden()).toBe(false);
    expect(h.questsHidden()).toBe(true);
    // The docked action still plays the marker.
    h.clickDetail("#drawer-play");
    expect(h.plays()).toEqual([mid]);
  });

  it("closing the docked detail returns the quest chain to the rail", () => {
    const h = mounted(true);
    const q = h.quests().find((x) => x.markerIds.length > 0);
    if (!q || !q.markerIds[0]) throw new Error("fixture needs a quest");

    h.clickMarker(q.id, q.markerIds[0]);
    expect(h.questsHidden()).toBe(true);
    h.clickDetail("#drawer-x");
    expect(h.detailHidden()).toBe(true);
    expect(h.detailHtml()).toBe("");
    expect(h.questsHidden()).toBe(false);

    h.clickMarker(q.id, q.markerIds[0]);
    expect(h.questsHidden()).toBe(true);
    h.clickDetail("#rail-back");
    expect(h.detailHidden()).toBe(true);
    expect(h.questsHidden()).toBe(false);
  });

  it("keeps the floating drawer below 1024px", () => {
    const h = mounted(false);
    expect(h.classes()).toContain("view-map");
    expect(h.classes()).not.toContain("view-dt");
    expect(h.html()).toContain("map-screen");
    expect(h.html()).toContain('id="drawer"');
    expect(h.html()).not.toContain("dt-shell");

    const q = h.quests().find((x) => x.markerIds.length > 0);
    if (!q || !q.markerIds[0]) throw new Error("fixture needs a quest");
    h.clickMarker(q.id, q.markerIds[0]);
    expect(h.detailHtml()).toContain('id="drawer-play"');
    expect(h.detailHidden()).toBe(false);
  });
});

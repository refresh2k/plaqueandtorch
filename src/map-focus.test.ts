import { afterEach, describe, expect, it } from "vitest";
import { STARTING_LIT_RADIUS_KM } from "./game-config.js";
import { visibleMarkers } from "./fog.js";
import {
  drawerRevealDelta,
  MAP_FOCUS_MARGIN_PX,
  reassertStageFocus,
  stageMountDelta,
} from "./map-focus.js";
import type { FocusViewport } from "./map-focus.js";
import { localTorchCamera, worldToScreen } from "./map-camera.js";
import { activeMarkers } from "./marker-sets.js";
import { DEMO_MARKERS } from "./markers.js";
import { emptyProgress, type GameProgress } from "./types.js";
import { layoutDots, mountMap } from "./views/map-view.js";

describe("stageMountDelta", () => {
  it("scrolls the stage top to the viewport top when pushed below the fold", () => {
    expect(stageMountDelta({ top: 260, bottom: 760 }, 740)).toBe(260);
  });

  it("scrolls up when the stage sits above the viewport", () => {
    expect(stageMountDelta({ top: -40, bottom: 420 }, 740)).toBe(-40);
  });

  it("holds still when the whole stage already fits (desktop, no jump)", () => {
    expect(stageMountDelta({ top: 60, bottom: 700 }, 900)).toBe(0);
  });

  it("holds still on an exact edge fit", () => {
    expect(stageMountDelta({ top: 0, bottom: 740 }, 740)).toBe(0);
  });
});

describe("drawerRevealDelta", () => {
  it("scrolls a below-fold card fully into view with breathing room", () => {
    expect(drawerRevealDelta({ top: 182, bottom: 372 }, 360)).toBe(
      372 - 360 + MAP_FOCUS_MARGIN_PX,
    );
  });

  it("scrolls up for an above-fold card", () => {
    expect(drawerRevealDelta({ top: -30, bottom: 150 }, 700)).toBe(
      -30 - MAP_FOCUS_MARGIN_PX,
    );
  });

  it("holds still when the card already fits (Next/Previous never jump)", () => {
    expect(drawerRevealDelta({ top: 262, bottom: 452 }, 740)).toBe(0);
  });

  it("holds still on an exact edge fit", () => {
    expect(drawerRevealDelta({ top: 0, bottom: 360 }, 360)).toBe(0);
  });

  it("aligns the top of a card taller than the viewport", () => {
    expect(drawerRevealDelta({ top: 120, bottom: 920 }, 700)).toBe(120);
  });
});

describe("reassertStageFocus", () => {
  type TestWin = FocusViewport & { readonly scrollY: number };
  const win = (scrollY: number, calls: ScrollCall[]): TestWin =>
    ({
      innerHeight: 700,
      scrollY,
      scrollBy: (o: { top: number }) => {
        calls.push({ top: o.top });
      },
    }) as unknown as TestWin;
  const stage = (top: number, connected = true): HTMLElement =>
    ({
      isConnected: connected,
      getBoundingClientRect: () => ({ top, bottom: top + 100 }),
    }) as unknown as HTMLElement;

  it("finishes a mount scroll nudged down by a late shift", () => {
    const calls: ScrollCall[] = [];
    reassertStageFocus(stage(45), 250, true, win(250, calls));
    expect(calls).toEqual([{ top: 45 }]);
  });

  it("never fires on desktop (no mount scroll ran)", () => {
    const calls: ScrollCall[] = [];
    reassertStageFocus(stage(258), 0, false, win(0, calls));
    expect(calls).toHaveLength(0);
  });

  it("never yanks after a user scroll", () => {
    const calls: ScrollCall[] = [];
    reassertStageFocus(stage(45), 250, true, win(180, calls));
    expect(calls).toHaveLength(0);
  });

  it("skips an unmounted stage", () => {
    const calls: ScrollCall[] = [];
    reassertStageFocus(stage(45, false), 250, true, win(250, calls));
    expect(calls).toHaveLength(0);
  });

  it("holds still when the stage is at or above the viewport top", () => {
    const calls: ScrollCall[] = [];
    reassertStageFocus(stage(0), 250, true, win(250, calls));
    reassertStageFocus(stage(-10), 250, true, win(250, calls));
    expect(calls).toHaveLength(0);
  });
});

/**
 * Mount-level scroll behavior through the real mountMap, driven with minimal
 * fakes (the suite runs in Node with no DOM library). A viewport emulator
 * tracks accumulated page scroll so rects move like a real page: every
 * scrollBy shifts subsequent getBoundingClientRect results.
 */

interface ScrollCall {
  top: number;
}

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

/** No-op 2d context: draw() runs its full layout path against it. */
function fakeCtx(): CanvasRenderingContext2D {
  const gradient = { addColorStop: () => {} };
  return new Proxy(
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
}

interface MountHarness {
  calls: ScrollCall[];
  scrollY: () => number;
  stageRect: () => { top: number; bottom: number };
  cardRect: () => { top: number; bottom: number };
  tapMarkerHome: () => void;
  clickDrawer: (which: "#drawer-x" | "#drawer-prev" | "#drawer-next") => void;
  drawerHidden: () => boolean;
  hasViewClass: (c: string) => boolean;
  /** Emulate content above the stage growing after mount (late wrap). */
  shiftLayout: (px: number) => void;
  /** Emulate a user scroll (moves scrollY without recording a call). */
  userScrollBy: (dy: number) => void;
  /** Run rAF callbacks the view scheduled (mount reassert). */
  runRaf: () => void;
  cleanup: () => void;
}

function mountMapWithScrollFakes(opts: {
  viewportH: number;
  stageW: number;
  stageH: number;
  stageBaseTop: number;
  cardH: number;
}): MountHarness {
  const calls: ScrollCall[] = [];
  let shift = 0;
  const viewport = {
    scrollY: 0,
    innerHeight: opts.viewportH,
    scrollBy(o: { top: number; behavior?: string }): void {
      calls.push({ top: o.top });
      viewport.scrollY += o.top;
    },
    span(baseTop: number, h: number): { top: number; bottom: number } {
      return {
        top: baseTop + shift - viewport.scrollY,
        bottom: baseTop + shift + h - viewport.scrollY,
      };
    },
  };
  // Drawer card sits at the stage bottom (CSS: margin 0 8px 8px).
  const cardBaseTop = opts.stageBaseTop + opts.stageH - opts.cardH - 8;

  const ctx = fakeCtx();
  const g = globalThis as unknown as Record<string, unknown>;
  const prevWindow = g.window;
  const prevDocument = g.document;
  const prevRO = g.ResizeObserver;
  const prevRAF = g.requestAnimationFrame;
  const prevCAF = g.cancelAnimationFrame;
  g.window = Object.assign(viewport, { devicePixelRatio: 1 });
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
  const rafCbs: FrameRequestCallback[] = [];
  g.requestAnimationFrame = (cb: FrameRequestCallback): number => {
    rafCbs.push(cb);
    return rafCbs.length;
  };
  g.cancelAnimationFrame = () => {};

  const stage = stubEl({
    clientWidth: opts.stageW,
    clientHeight: opts.stageH,
    isConnected: true,
    getBoundingClientRect: () =>
      viewport.span(opts.stageBaseTop, opts.stageH),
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
      right: opts.stageW,
      bottom: opts.stageH,
      x: 0,
      y: 0,
      width: opts.stageW,
      height: opts.stageH,
    }),
  });
  const card = stubEl({
    getBoundingClientRect: () => viewport.span(cardBaseTop, opts.cardH),
  });
  // drawer.innerHTML resets the buttons, like a real re-render.
  let drawerHtml = "";
  const freshButtons = (): Record<string, StubEl> => ({
    "#drawer-x": stubEl({}),
    "#drawer-prev": stubEl({}),
    "#drawer-next": stubEl({}),
    "#drawer-play": stubEl({}),
  });
  let buttons = freshButtons();
  const drawer = stubEl({
    hidden: true,
    querySelector: (sel: string) => {
      if (sel === ".drawer-card") return card;
      return buttons[sel] ?? null;
    },
  });
  Object.defineProperty(drawer, "innerHTML", {
    get: () => drawerHtml,
    set: (v: string) => {
      drawerHtml = v;
      buttons = freshButtons();
    },
  });
  const bySelector: Record<string, StubEl> = {
    "#map-stage": stage,
    "#map-canvas": canvas,
    "#drawer": drawer,
    "#quests": stubEl({ innerHTML: "" }),
    "#change-start": stubEl({}),
    "#zoom-in": stubEl({}),
    "#zoom-out": stubEl({}),
    "#zoom-us": stubEl({}),
    "#zoom-torch": stubEl({}),
    "#active-set": stubEl({ innerHTML: "" }),
  };
  const viewClasses = new Set<string>();
  const root = stubEl({
    innerHTML: "",
    querySelector: (sel: string) => bySelector[sel] ?? null,
    querySelectorAll: () => [],
    classList: {
      add: (c: string) => {
        viewClasses.add(c);
      },
      remove: (c: string) => {
        viewClasses.delete(c);
      },
    },
  });

  const home = DEMO_MARKERS[0]!;
  if (home.lat === null || home.lng === null) {
    throw new Error("fixture marker needs coordinates");
  }
  const progress: GameProgress = {
    ...emptyProgress(),
    hometown: { label: "Test Home", lat: home.lat, lng: home.lng },
    lit: [
      {
        lat: home.lat,
        lng: home.lng,
        radiusKm: STARTING_LIT_RADIUS_KM,
        reason: "home",
      },
    ],
    // A cached uncompleted cloud chain keeps this mount offline: the cloud
    // linking pass is skipped, exactly as on a device that already linked.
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
  const unmount = mountMap(root as unknown as HTMLElement, progress, {
    go: () => {},
    play: () => {},
    changeHome: () => {},
    save: () => Promise.resolve(),
  });

  // The tap target: same layout + camera math the view drew with, so the
  // tap lands exactly on the home marker's dot.
  const visible = visibleMarkers(activeMarkers(), progress);
  const dots = layoutDots(visible);
  const target = dots.find((d) => d.marker.id === home.id);
  if (!target) throw new Error("home marker is not on the map");
  const cam = localTorchCamera(
    home.lat,
    home.lng,
    STARTING_LIT_RADIUS_KM,
    opts.stageW,
    opts.stageH,
  );
  const s = worldToScreen(cam, target.x, target.y, opts.stageW, opts.stageH);

  return {
    calls,
    scrollY: () => viewport.scrollY,
    stageRect: () => viewport.span(opts.stageBaseTop, opts.stageH),
    cardRect: () => viewport.span(cardBaseTop, opts.cardH),
    tapMarkerHome: () => {
      const at = { pointerId: 1, clientX: s.x, clientY: s.y } as never;
      canvas.fire("pointerdown", at);
      canvas.fire("pointerup", at);
    },
    clickDrawer: (which) => {
      buttons[which]!.fire("click", {} as never);
    },
    drawerHidden: () => drawer.hidden as boolean,
    hasViewClass: (c: string) => viewClasses.has(c),
    shiftLayout: (px: number) => {
      shift += px;
    },
    userScrollBy: (dy: number) => {
      viewport.scrollY += dy;
    },
    runRaf: () => {
      const pending = rafCbs.splice(0, rafCbs.length);
      for (const cb of pending) cb(0);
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

const harnesses: MountHarness[] = [];
afterEach(() => {
  while (harnesses.length > 0) harnesses.pop()!.cleanup();
});

function mounted(
  opts: Parameters<typeof mountMapWithScrollFakes>[0],
): MountHarness {
  const h = mountMapWithScrollFakes(opts);
  harnesses.push(h);
  return h;
}

function expectFullyVisible(
  rect: { top: number; bottom: number },
  viewportH: number,
): void {
  expect(rect.top).toBeGreaterThanOrEqual(0);
  expect(rect.bottom).toBeLessThanOrEqual(viewportH);
}

describe("map mount focus", () => {
  it("scrolls the stage to the top of the viewport on arrival (mobile)", () => {
    const h = mounted({
      viewportH: 700,
      stageW: 390,
      stageH: 460,
      stageBaseTop: 250,
      cardH: 190,
    });
    expect(h.calls).toHaveLength(1);
    expect(h.calls[0]!.top).toBe(250);
    expect(h.scrollY()).toBe(250);
    expect(h.stageRect().top).toBe(0);
  });

  it("does not scroll on mount when the stage already fits (desktop)", () => {
    const h = mounted({
      viewportH: 900,
      stageW: 960,
      stageH: 640,
      stageBaseTop: 60,
      cardH: 190,
    });
    expect(h.calls).toHaveLength(0);
    expect(h.scrollY()).toBe(0);
  });

  it("finishes the mount scroll after a late layout shift", () => {
    const h = mounted({
      viewportH: 700,
      stageW: 390,
      stageH: 460,
      stageBaseTop: 250,
      cardH: 190,
    });
    expect(h.stageRect().top).toBe(0);
    // Font-driven wraps above the stage land after the mount scroll.
    h.shiftLayout(45);
    expect(h.stageRect().top).toBe(45);
    h.runRaf();
    expect(h.calls[h.calls.length - 1]!.top).toBe(45);
    expect(h.stageRect().top).toBe(0);
  });

  it("reassert never fires on desktop, even after a shift", () => {
    const h = mounted({
      viewportH: 900,
      stageW: 960,
      stageH: 640,
      stageBaseTop: 60,
      cardH: 190,
    });
    h.shiftLayout(45);
    h.runRaf();
    expect(h.calls).toHaveLength(0);
  });

  it("tags the view for scroll room on mount, untags on unmount", () => {
    const h = mounted({
      viewportH: 700,
      stageW: 390,
      stageH: 460,
      stageBaseTop: 250,
      cardH: 190,
    });
    expect(h.hasViewClass("view-map")).toBe(true);
    h.cleanup();
    expect(h.hasViewClass("view-map")).toBe(false);
  });

  it("reassert never yanks after a user scroll", () => {
    const h = mounted({
      viewportH: 700,
      stageW: 390,
      stageH: 460,
      stageBaseTop: 250,
      cardH: 190,
    });
    h.shiftLayout(45);
    h.userScrollBy(-100);
    const before = h.calls.length;
    h.runRaf();
    expect(h.calls.length).toBe(before);
  });
});

describe("drawer reveal scroll", () => {
  it("scrolls the drawer card fully into the viewport on open", () => {
    // Short viewport (landscape phone): even after the mount scroll the
    // bottom-anchored card hangs below the fold until the reveal runs.
    const h = mounted({
      viewportH: 360,
      stageW: 640,
      stageH: 380,
      stageBaseTop: 200,
      cardH: 190,
    });
    expect(h.drawerHidden()).toBe(true);
    h.tapMarkerHome();
    expect(h.drawerHidden()).toBe(false);
    // Mount scroll + reveal scroll, and the card ends fully on screen.
    expect(h.calls.length).toBeGreaterThanOrEqual(2);
    expectFullyVisible(h.cardRect(), 360);
  });

  it("leaves the scroll alone when the opened card already fits", () => {
    const h = mounted({
      viewportH: 700,
      stageW: 390,
      stageH: 460,
      stageBaseTop: 250,
      cardH: 190,
    });
    const afterMount = h.calls.length;
    h.tapMarkerHome();
    expect(h.drawerHidden()).toBe(false);
    expect(h.calls.length).toBe(afterMount);
    expectFullyVisible(h.cardRect(), 700);
  });

  it("keeps the drawer in view across Next/Previous with no jump", () => {
    const h = mounted({
      viewportH: 700,
      stageW: 390,
      stageH: 460,
      stageBaseTop: 250,
      cardH: 190,
    });
    h.tapMarkerHome();
    const afterOpen = h.calls.length;
    h.clickDrawer("#drawer-next");
    expect(h.drawerHidden()).toBe(false);
    expectFullyVisible(h.cardRect(), 700);
    h.clickDrawer("#drawer-prev");
    expect(h.drawerHidden()).toBe(false);
    expectFullyVisible(h.cardRect(), 700);
    expect(h.calls.length).toBe(afterOpen);
  });

  it("closing the drawer never resets the scroll", () => {
    const h = mounted({
      viewportH: 700,
      stageW: 390,
      stageH: 460,
      stageBaseTop: 250,
      cardH: 190,
    });
    h.tapMarkerHome();
    const settled = h.scrollY();
    expect(settled).toBeGreaterThan(0);
    const callsBefore = h.calls.length;
    h.clickDrawer("#drawer-x");
    expect(h.drawerHidden()).toBe(true);
    expect(h.calls.length).toBe(callsBefore);
    expect(h.scrollY()).toBe(settled);
  });

  it("desktop taps never move the page", () => {
    const h = mounted({
      viewportH: 900,
      stageW: 960,
      stageH: 640,
      stageBaseTop: 60,
      cardH: 190,
    });
    h.tapMarkerHome();
    expect(h.drawerHidden()).toBe(false);
    h.clickDrawer("#drawer-next");
    h.clickDrawer("#drawer-x");
    expect(h.drawerHidden()).toBe(true);
    expect(h.calls).toHaveLength(0);
  });
});

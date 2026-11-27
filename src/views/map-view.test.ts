/**
 * Map frame lifecycle: every draw() starts from a clean transparent
 * bitmap. The water/land/fog covers are translucent (the cartography
 * backdrop shows through), so without a per-frame clear each frame
 * composites over the last one and every pan/zoom freezes stepped ghosts
 * of the glow rim and the geography. Follows the codebase's fake-node
 * patterns — no DOM library.
 */
import { afterEach, describe, expect, it } from "vitest";
import { STARTING_LIT_RADIUS_KM } from "../game-config.js";
import { emptyProgress, type GameProgress, type Marker } from "../types.js";
import { mountMap, resetQuestSelectionForTest } from "./map-view.js";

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

interface CtxEvent {
  kind: "call" | "set";
  name: string;
  value: unknown;
}

type RecordingCtx = CanvasRenderingContext2D & { __events: CtxEvent[] };

/** Canvas2d fake recording calls and property writes in order. */
function recordingCtx(): RecordingCtx {
  const events: CtxEvent[] = [];
  const gradient = { addColorStop: () => {} };
  return new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === "__events") return events;
        if (prop === "canvas") return {};
        return (...args: unknown[]) => {
          events.push({ kind: "call", name: String(prop), value: args });
          if (typeof prop === "string" && prop.startsWith("create")) {
            return gradient;
          }
          return undefined;
        };
      },
      set(_t, prop, value) {
        events.push({ kind: "set", name: String(prop), value });
        return true;
      },
    },
  ) as unknown as RecordingCtx;
}

function callsOf(ctx: RecordingCtx, name: string): unknown[][] {
  return ctx.__events
    .filter((e) => e.kind === "call" && e.name === name)
    .map((e) => e.value as unknown[]);
}

function callIndices(ctx: RecordingCtx, name: string): number[] {
  const out: number[] = [];
  ctx.__events.forEach((e, i) => {
    if (e.kind === "call" && e.name === name) out.push(i);
  });
  return out;
}

const STAGE_W = 390;
const STAGE_H = 460;

interface FrameHarness {
  mainCtx: RecordingCtx;
  redraw: () => void;
  cleanup: () => void;
}

/** Mount the map (mobile path) with a recording main context. */
function mountFrame(): FrameHarness {
  const mainCtx = recordingCtx();
  const g = globalThis as unknown as Record<string, unknown>;
  const prevWindow = g.window;
  const prevDocument = g.document;
  const prevRO = g.ResizeObserver;
  const prevRAF = g.requestAnimationFrame;
  const prevCAF = g.cancelAnimationFrame;
  g.window = {
    scrollY: 0,
    innerHeight: 847,
    scrollBy: () => {},
    devicePixelRatio: 1,
  };
  g.document = {
    createElement: (tag: string) =>
      tag === "canvas"
        ? { width: 0, height: 0, getContext: () => recordingCtx() }
        : stubEl({}),
  };
  let roCb: (() => void) | null = null;
  g.ResizeObserver = class {
    constructor(cb: () => void) {
      roCb = cb;
    }
    observe(): void {}
    disconnect(): void {}
  };
  g.requestAnimationFrame = (): number => 0;
  g.cancelAnimationFrame = () => {};

  const stage = stubEl({
    clientWidth: STAGE_W,
    clientHeight: STAGE_H,
    isConnected: true,
    getBoundingClientRect: () => ({ top: 120, bottom: 120 + STAGE_H }),
  });
  const canvas = stubEl({
    width: 0,
    height: 0,
    style: {},
    getContext: () => mainCtx,
    setPointerCapture: () => {},
    getBoundingClientRect: () => ({
      left: 0,
      top: 0,
      right: STAGE_W,
      bottom: STAGE_H,
      x: 0,
      y: 0,
      width: STAGE_W,
      height: STAGE_H,
    }),
  });
  const bySelector: Record<string, StubEl> = {
    "#map-stage": stage,
    "#map-canvas": canvas,
    "#drawer": stubEl({ hidden: true, innerHTML: "" }),
    "#quests": stubEl({ innerHTML: "" }),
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

  const progress: GameProgress = {
    ...emptyProgress(),
    hometown: { label: "Test Home", lat: 32.4065, lng: -87.019 },
    lit: [
      {
        lat: 32.4065,
        lng: -87.019,
        radiusKm: STARTING_LIT_RADIUS_KM,
        reason: "home",
      },
    ],
  };
  const unmount = mountMap(root as unknown as HTMLElement, progress, {
    go: () => {},
    play: (_m: Marker) => {},
    changeHome: () => {},
    save: (_p: GameProgress) => Promise.resolve(),
  });
  if (!roCb) throw new Error("map observes stage resizes");
  const redraw = roCb;
  return {
    mainCtx,
    redraw,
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

describe("map frame lifecycle", () => {
  const harnesses: FrameHarness[] = [];
  afterEach(() => {
    resetQuestSelectionForTest();
    while (harnesses.length > 0) harnesses.pop()!.cleanup();
  });

  function mounted(): FrameHarness {
    const h = mountFrame();
    harnesses.push(h);
    return h;
  }

  it("clears the full bitmap before the first cover fill", () => {
    const h = mounted();
    const clears = callsOf(h.mainCtx, "clearRect");
    const fills = callIndices(h.mainCtx, "fillRect");
    expect(fills.length).toBeGreaterThan(0);
    // One clear per draw, ahead of every cover fill — never composited
    // over the previous frame.
    expect(clears).toHaveLength(1);
    expect(callIndices(h.mainCtx, "clearRect")[0]).toBeLessThan(fills[0]!);
    // Device-pixel clear covering the whole stage bitmap (dpr 1 here).
    expect(clears[0]).toEqual([0, 0, STAGE_W, STAGE_H]);
    // The clear runs under the identity transform (full bitmap), then the
    // draw transform is back in place for the covers.
    const clearIdx = callIndices(h.mainCtx, "clearRect")[0]!;
    const transforms = h.mainCtx.__events
      .map((e, i) => ({ e, i }))
      .filter(
        ({ e }) =>
          e.kind === "call" && (e as CtxEvent).name === "setTransform",
      );
    const before = transforms.filter(({ i }) => i < clearIdx).at(-1);
    expect((before!.e.value as unknown[]).slice(0, 4)).toEqual([1, 0, 0, 1]);
    // Balanced state: the clear's save/restore leaves no residue.
    expect(callsOf(h.mainCtx, "save")).toHaveLength(
      callsOf(h.mainCtx, "restore").length,
    );
  });

  it("starts every redraw clean, never stacking frames", () => {
    const h = mounted();
    h.redraw();
    const clears = callIndices(h.mainCtx, "clearRect");
    const fills = callIndices(h.mainCtx, "fillRect");
    expect(clears).toHaveLength(2);
    // The second frame's covers all land after the second clear: no fill
    // ever paints over the previous frame's pixels.
    const secondClear = clears[1]!;
    const firstFrameFills = fills.filter((i) => i < secondClear);
    const secondFrameFills = fills.filter((i) => i > secondClear);
    expect(firstFrameFills.length).toBeGreaterThan(0);
    expect(secondFrameFills.length).toBeGreaterThan(0);
    expect(secondFrameFills[0]).toBeGreaterThan(secondClear);
  });
});

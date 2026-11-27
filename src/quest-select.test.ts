import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { STARTING_LIT_RADIUS_KM } from "./game-config.js";
import {
  clampCamera,
  projectWorld,
  usOverviewCamera,
} from "./map-camera.js";
import { CLUSTER_ZOOM_FACTOR } from "./map-clusters.js";
import { DEMO_MARKERS, getMarker } from "./markers.js";
import { questProgress } from "./quests.js";
import { emptyProgress, type GameProgress, type Quest } from "./types.js";
import {
  QUEST_HIGHLIGHT,
  QUEST_PIN_RING_R,
  mountMap,
  renderQuests,
  resetQuestSelectionForTest,
  type QuestListHooks,
} from "./views/map-view.js";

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

/** Fake click target landing on a quest card (not on a marker row). */
function cardTarget(qid: string): unknown {
  return {
    closest: (sel: string) =>
      sel === "[data-quest-id]" ? { getAttribute: () => qid } : null,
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

const QUEST_A: Quest = {
  id: "q-a",
  name: "Quest A",
  theme: "River & Gulf",
  markerIds: ["ms-09", "al-05", "ms-04"],
  summary: "Follow the river thread.",
  origin: "local",
  completedAt: null,
};

const QUEST_B: Quest = {
  id: "q-b",
  name: "Quest B",
  theme: "Music & Culture",
  markerIds: ["ms-02", "ms-03"],
  summary: "Follow the music thread.",
  origin: "local",
  completedAt: null,
};

function questProgressFixture(conquered: string[] = ["ms-09"]): GameProgress {
  return { ...emptyProgress(), quests: [QUEST_A, QUEST_B], conquered };
}

function hooksFixture(selectedId: string | null = null): QuestListHooks & {
  onSelect: Mock<(questId: string) => void>;
  onMarker: Mock<(questId: string, markerId: string) => void>;
} {
  return {
    selectedId,
    onSelect: vi.fn(),
    onMarker: vi.fn(),
  };
}

/** The rendered card block for one quest id. */
function cardBlock(html: string, qid: string): string {
  const cards = html.split("<button");
  const hit = cards.find((c) => c.includes(`data-quest-id="${qid}"`));
  if (!hit) throw new Error(`no card for ${qid}`);
  return hit;
}

describe("renderQuests", () => {
  it("renders each quest as a button with proper semantics", () => {
    const root = stubEl({ innerHTML: "" });
    renderQuests(
      root as unknown as HTMLElement,
      questProgressFixture(),
      hooksFixture(),
    );
    const html = root.innerHTML as string;
    expect(html).not.toContain("<div class=\"quest");
    expect(html.match(/<button/g)?.length).toBe(2);
    expect(html).toContain('<button type="button" class="quest');
    expect(html).toContain('data-quest-id="q-a"');
    expect(html).toContain('data-quest-id="q-b"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('aria-label="Quest A, 1 of 3 markers"');
  });

  it("marks progress, the next stop, and conquered markers", () => {
    const root = stubEl({ innerHTML: "" });
    renderQuests(
      root as unknown as HTMLElement,
      questProgressFixture(),
      hooksFixture(),
    );
    const html = root.innerHTML as string;
    const block = cardBlock(html, "q-a");
    expect(block).toContain("1/3 markers");
    // ms-09 conquered, al-05 next: arrow on the next stop, tick on done.
    expect(block).toContain("→ ");
    expect(block).toContain("data-marker-id=\"ms-09\"");
    expect(block).toContain("q-done");
    expect(block).toContain("✓");
    // Conquered rows keep their marker id — they stay tappable.
    expect(block).toMatch(/data-marker-id="ms-09"[^>]*class="[^"]*q-done/);
  });

  it("marks the selected card and labels it Selected", () => {
    const root = stubEl({ innerHTML: "" });
    renderQuests(
      root as unknown as HTMLElement,
      questProgressFixture(),
      hooksFixture("q-a"),
    );
    const html = root.innerHTML as string;
    const a = cardBlock(html, "q-a");
    const b = cardBlock(html, "q-b");
    expect(a).toContain("quest--selected");
    expect(a).toContain('aria-pressed="true"');
    expect(a).toContain("quest-selected-label");
    expect(a).toContain(">Selected<");
    expect(b).not.toContain("quest--selected");
    expect(b).toContain('aria-pressed="false"');
    expect(b).not.toContain(">Selected<");
  });

  it("tapping a card selects the quest (not the marker)", () => {
    const root = stubEl({ innerHTML: "" });
    const hooks = hooksFixture();
    renderQuests(root as unknown as HTMLElement, questProgressFixture(), hooks);
    root.fire("click", { target: cardTarget("q-b") } as never);
    expect(hooks.onSelect).toHaveBeenCalledTimes(1);
    expect(hooks.onSelect).toHaveBeenCalledWith("q-b");
    expect(hooks.onMarker).not.toHaveBeenCalled();
  });

  it("tapping a marker name opens the marker (not the card)", () => {
    const root = stubEl({ innerHTML: "" });
    const hooks = hooksFixture("q-a");
    renderQuests(root as unknown as HTMLElement, questProgressFixture(), hooks);
    root.fire("click", { target: markerTarget("q-a", "al-05") } as never);
    expect(hooks.onMarker).toHaveBeenCalledTimes(1);
    expect(hooks.onMarker).toHaveBeenCalledWith("q-a", "al-05");
    expect(hooks.onSelect).not.toHaveBeenCalled();
  });

  it("re-rendering swaps the listener instead of stacking it", () => {
    const root = stubEl({ innerHTML: "" });
    const first = hooksFixture();
    renderQuests(root as unknown as HTMLElement, questProgressFixture(), first);
    const second = hooksFixture();
    renderQuests(root as unknown as HTMLElement, questProgressFixture(), second);
    root.fire("click", { target: cardTarget("q-a") } as never);
    expect(first.onSelect).not.toHaveBeenCalled();
    expect(second.onSelect).toHaveBeenCalledTimes(1);
  });

  it("shows the empty message with no buttons when no quests exist", () => {
    const root = stubEl({ innerHTML: "" });
    const hooks = hooksFixture();
    renderQuests(
      root as unknown as HTMLElement,
      { ...emptyProgress(), quests: [] },
      hooks,
    );
    const html = root.innerHTML as string;
    expect(html).toContain("No quests here yet");
    expect(html).not.toContain("<button");
    root.fire("click", { target: cardTarget("q-a") } as never);
    expect(hooks.onSelect).not.toHaveBeenCalled();
  });
});

/**
 * Mount-level quest selection through the real mountMap, driven with minimal
 * fakes (the suite runs in Node with no DOM library). The canvas context
 * records strokes so the tests can see the quest highlight ring.
 */

interface CtxTape {
  strokes: string[];
  arcs: number[];
  clear: () => void;
}

function recordingCtx(): { ctx: CanvasRenderingContext2D; tape: CtxTape } {
  const strokes: string[] = [];
  const arcs: number[] = [];
  const gradient = { addColorStop: () => {} };
  const ctx = new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === "canvas") return {};
        return (...args: unknown[]) => {
          if (prop === "arc") arcs.push(args[2] as number);
          return typeof prop === "string" && prop.startsWith("create")
            ? gradient
            : undefined;
        };
      },
      set(_t, prop, value) {
        if (prop === "strokeStyle") strokes.push(value as string);
        return true;
      },
    },
  ) as unknown as CanvasRenderingContext2D;
  return {
    ctx,
    tape: {
      strokes,
      arcs,
      clear: () => {
        strokes.length = 0;
        arcs.length = 0;
      },
    },
  };
}

interface SelectHarness {
  questsHtml: () => string;
  clickCard: (qid: string) => void;
  clickMarker: (qid: string, mid: string) => void;
  quests: () => Quest[];
  camera: () => { cx: number; cy: number; zoom: number };
  finishTweens: () => void;
  drawerHidden: () => boolean;
  drawerHtml: () => string;
  tape: CtxTape;
  cleanup: () => void;
}

function mountMapWithQuestFakes(opts: { conquered?: string[] } = {}): SelectHarness {
  const { ctx, tape } = recordingCtx();
  const g = globalThis as unknown as Record<string, unknown>;
  const prevWindow = g.window;
  const prevDocument = g.document;
  const prevRO = g.ResizeObserver;
  const prevRAF = g.requestAnimationFrame;
  const prevCAF = g.cancelAnimationFrame;
  const viewport = {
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
  const rafCbs: FrameRequestCallback[] = [];
  g.requestAnimationFrame = (cb: FrameRequestCallback): number => {
    rafCbs.push(cb);
    return rafCbs.length;
  };
  g.cancelAnimationFrame = () => {};

  const stageW = 390;
  const stageH = 460;
  const stage = stubEl({
    clientWidth: stageW,
    clientHeight: stageH,
    isConnected: true,
    getBoundingClientRect: () => ({ top: 250, bottom: 250 + stageH }),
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
  const card = stubEl({
    getBoundingClientRect: () => ({ top: 300, bottom: 490 }),
  });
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
  const questsEl = stubEl({ innerHTML: "" });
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
    "#active-set": stubEl({ innerHTML: "" }),
  };
  const root = stubEl({
    innerHTML: "",
    querySelector: (sel: string) => bySelector[sel] ?? null,
    querySelectorAll: () => [],
    classList: { add: () => {}, remove: () => {} },
  });

  const home = DEMO_MARKERS[0]!;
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
    conquered: opts.conquered ?? [],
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
    questsHtml: () => questsEl.innerHTML as string,
    clickCard: (qid: string) => {
      questsEl.fire("click", { target: cardTarget(qid) } as never);
    },
    clickMarker: (qid: string, mid: string) => {
      questsEl.fire("click", { target: markerTarget(qid, mid) } as never);
    },
    quests: () => saved.quests,
    camera: () =>
      (viewport as unknown as { __ptMap: { camera: { cx: number; cy: number; zoom: number } } })
        .__ptMap.camera,
    finishTweens: () => {
      const pending = rafCbs.splice(0, rafCbs.length);
      const doneAt = performance.now() + 5000;
      for (const cb of pending) cb(doneAt);
    },
    drawerHidden: () => drawer.hidden as boolean,
    drawerHtml: () => drawerHtml,
    tape,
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

const selectHarnesses: SelectHarness[] = [];
beforeEach(() => {
  resetQuestSelectionForTest();
});
afterEach(() => {
  while (selectHarnesses.length > 0) selectHarnesses.pop()!.cleanup();
});

function mountedSelect(opts?: { conquered?: string[] }): SelectHarness {
  const h = mountMapWithQuestFakes(opts ?? {});
  selectHarnesses.push(h);
  return h;
}

/** Generated (non-empty) quests from the harness save. */
function playableQuests(h: SelectHarness): Quest[] {
  const list = h.quests().filter((q) => q.markerIds.length > 0);
  if (list.length < 2) throw new Error("fixture needs two generated quests");
  return list;
}

describe("quest selection on the map", () => {
  it("tapping a card selects it, one at a time", () => {
    const h = mountedSelect();
    const [qa, qb] = playableQuests(h) as [Quest, Quest];
    expect(h.questsHtml()).not.toContain("quest--selected");

    h.clickCard(qa.id);
    let html = h.questsHtml();
    expect(cardBlock(html, qa.id)).toContain("quest--selected");
    expect(cardBlock(html, qa.id)).toContain(">Selected<");
    expect(cardBlock(html, qb.id)).not.toContain("quest--selected");

    h.clickCard(qb.id);
    html = h.questsHtml();
    expect(cardBlock(html, qb.id)).toContain("quest--selected");
    expect(cardBlock(html, qa.id)).not.toContain("quest--selected");
    expect(html.match(/quest--selected/g)?.length).toBe(1);
  });

  it("selecting pans the camera to the quest's next marker", () => {
    const h = mountedSelect();
    const [qa] = playableQuests(h) as [Quest, Quest];
    const before = { ...h.camera() };

    h.clickCard(qa.id);
    h.finishTweens();
    const after = h.camera();

    const qp = questProgress(qa, []);
    const next = getMarker(qp.nextId as string);
    if (!next || next.lat === null || next.lng === null) {
      throw new Error("fixture quest needs a placed next marker");
    }
    const p = projectWorld(next.lat, next.lng);
    const declustered = usOverviewCamera(390, 460).zoom * CLUSTER_ZOOM_FACTOR;
    const expected = clampCamera(
      { cx: p.x, cy: p.y, zoom: Math.max(before.zoom, declustered) },
      390,
      460,
    );
    expect(after.cx).toBeCloseTo(expected.cx, 6);
    expect(after.cy).toBeCloseTo(expected.cy, 6);
    expect(after.zoom).toBeCloseTo(expected.zoom, 6);
    // And the map actually moved there.
    expect(after.cx !== before.cx || after.cy !== before.cy).toBe(true);
  });

  it("marker-name tap centers the camera on the tapped marker, not the next stop", () => {
    const h = mountedSelect();
    const qa = playableQuests(h).find((q) => q.markerIds.length >= 2);
    if (!qa) throw new Error("fixture needs a quest with two markers");
    const qp = questProgress(qa, []);
    const nextId = qp.nextId as string;
    const tappedId = qa.markerIds[qa.markerIds.length - 1] as string;
    expect(tappedId).not.toBe(nextId);
    const tapped = getMarker(tappedId);
    const next = getMarker(nextId);
    if (!tapped || tapped.lat === null || tapped.lng === null) {
      throw new Error("fixture tapped marker needs coordinates");
    }
    if (!next || next.lat === null || next.lng === null) {
      throw new Error("fixture next marker needs coordinates");
    }
    const before = { ...h.camera() };

    h.clickMarker(qa.id, tappedId);
    h.finishTweens();
    const after = h.camera();

    const p = projectWorld(tapped.lat, tapped.lng);
    const declustered = usOverviewCamera(390, 460).zoom * CLUSTER_ZOOM_FACTOR;
    const expected = clampCamera(
      { cx: p.x, cy: p.y, zoom: Math.max(before.zoom, declustered) },
      390,
      460,
    );
    expect(after.cx).toBeCloseTo(expected.cx, 6);
    expect(after.cy).toBeCloseTo(expected.cy, 6);
    expect(after.zoom).toBeCloseTo(expected.zoom, 6);
    // The fixture must actually discriminate: the next stop's clamped
    // target has to differ from the tapped marker's.
    const pn = projectWorld(next.lat, next.lng);
    const expectedNext = clampCamera(
      { cx: pn.x, cy: pn.y, zoom: Math.max(before.zoom, declustered) },
      390,
      460,
    );
    expect(
      Math.abs(expected.cx - expectedNext.cx) +
        Math.abs(expected.cy - expectedNext.cy),
    ).toBeGreaterThan(0);
    // Drawer and camera agree on the tapped marker.
    expect(h.drawerHidden()).toBe(false);
    expect(h.drawerHtml()).toContain(tapped.title);
  });

  it("card tap still targets the next stop when the first stop is conquered", () => {
    const h = mountedSelect();
    const qa = playableQuests(h).find((q) => q.markerIds.length >= 3);
    if (!qa) throw new Error("fixture needs a quest with three markers");
    const first = qa.markerIds[0] as string;
    h.cleanup();
    selectHarnesses.pop();

    const h2 = mountedSelect({ conquered: [first] });
    const q2 = h2.quests().find((q) => q.id === qa.id);
    if (!q2) throw new Error("fixture quest id did not survive the remount");
    const qp = questProgress(q2, [first]);
    const nextId = qp.nextId as string;
    expect(nextId).toBe(qa.markerIds[1]);
    expect(nextId).not.toBe(first);
    const next = getMarker(nextId);
    if (!next || next.lat === null || next.lng === null) {
      throw new Error("fixture next marker needs coordinates");
    }
    const before = { ...h2.camera() };

    h2.clickCard(qa.id);
    h2.finishTweens();
    const after = h2.camera();

    const p = projectWorld(next.lat, next.lng);
    const declustered = usOverviewCamera(390, 460).zoom * CLUSTER_ZOOM_FACTOR;
    const expected = clampCamera(
      { cx: p.x, cy: p.y, zoom: Math.max(before.zoom, declustered) },
      390,
      460,
    );
    expect(after.cx).toBeCloseTo(expected.cx, 6);
    expect(after.cy).toBeCloseTo(expected.cy, 6);
    expect(after.zoom).toBeCloseTo(expected.zoom, 6);
  });

  it("rings the selected quest's pins gold on the canvas", () => {
    const h = mountedSelect();
    const [qa] = playableQuests(h) as [Quest, Quest];
    expect(h.tape.strokes).not.toContain(QUEST_HIGHLIGHT);

    h.clickCard(qa.id);
    expect(h.tape.strokes).toContain(QUEST_HIGHLIGHT);
    expect(h.tape.arcs).toContain(QUEST_PIN_RING_R);
  });

  it("tapping a marker name opens its drawer with Play", () => {
    const h = mountedSelect();
    const [qa] = playableQuests(h) as [Quest, Quest];
    const mid = qa.markerIds[0] as string;
    const m = getMarker(mid);
    if (!m) throw new Error("fixture marker missing");

    h.clickMarker(qa.id, mid);
    expect(h.drawerHidden()).toBe(false);
    expect(h.drawerHtml()).toContain(m.title);
    expect(h.drawerHtml()).toContain('id="drawer-play"');
  });

  it("tapping a marker in an unselected quest selects that quest first", () => {
    const h = mountedSelect();
    const [qa, qb] = playableQuests(h) as [Quest, Quest];
    h.clickCard(qa.id);
    expect(cardBlock(h.questsHtml(), qa.id)).toContain("quest--selected");

    const mid = qb.markerIds[0] as string;
    h.clickMarker(qb.id, mid);
    const html = h.questsHtml();
    expect(cardBlock(html, qb.id)).toContain("quest--selected");
    expect(cardBlock(html, qa.id)).not.toContain("quest--selected");
    expect(h.drawerHidden()).toBe(false);
    expect(h.drawerHtml()).toContain(getMarker(mid)?.title as string);
  });

  it("conquered markers open the drawer read-only", () => {
    const h = mountedSelect();
    const [qa] = playableQuests(h) as [Quest, Quest];
    const mid = qa.markerIds[0] as string;
    h.cleanup();
    selectHarnesses.pop();

    const h2 = mountedSelect({ conquered: [mid] });
    h2.clickMarker(qa.id, mid);
    expect(h2.drawerHidden()).toBe(false);
    expect(h2.drawerHtml()).toContain("Conquered");
    expect(h2.drawerHtml()).not.toContain("drawer-play");
  });

  it("selection survives a map remount", () => {
    const h = mountedSelect();
    const [qa] = playableQuests(h) as [Quest, Quest];
    h.clickCard(qa.id);
    expect(cardBlock(h.questsHtml(), qa.id)).toContain("quest--selected");
    h.cleanup();
    selectHarnesses.pop();

    const h2 = mountedSelect();
    expect(cardBlock(h2.questsHtml(), qa.id)).toContain("quest--selected");
    expect(cardBlock(h2.questsHtml(), qa.id)).toContain('aria-pressed="true"');
  });

  it("a stale selection clears when the quest list no longer has it", () => {
    const h = mountedSelect();
    const [qa] = playableQuests(h) as [Quest, Quest];
    h.clickCard(qa.id);
    expect(h.questsHtml()).toContain("quest--selected");
    h.cleanup();
    selectHarnesses.pop();

    // Remount with nothing lit: no quests at all, nothing to select.
    const home = DEMO_MARKERS[0]!;
    const g = globalThis as unknown as Record<string, unknown>;
    const prevWindow = g.window;
    const prevDocument = g.document;
    const prevRO = g.ResizeObserver;
    const prevRAF = g.requestAnimationFrame;
    const prevCAF = g.cancelAnimationFrame;
    try {
      const { ctx } = recordingCtx();
      g.window = {
        scrollY: 0,
        innerHeight: 700,
        scrollBy: () => {},
        devicePixelRatio: 1,
      };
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
      g.requestAnimationFrame = () => 0;
      g.cancelAnimationFrame = () => {};
      const questsEl = stubEl({ innerHTML: "" });
      const root = stubEl({
        innerHTML: "",
        querySelector: (sel: string) =>
          sel === "#map-stage"
            ? stubEl({
                clientWidth: 390,
                clientHeight: 460,
                isConnected: true,
                getBoundingClientRect: () => ({ top: 250, bottom: 710 }),
              })
            : sel === "#map-canvas"
              ? stubEl({
                  width: 0,
                  height: 0,
                  style: {},
                  getContext: () => ctx,
                  setPointerCapture: () => {},
                  getBoundingClientRect: () => ({
                    left: 0,
                    top: 0,
                    right: 390,
                    bottom: 460,
                    x: 0,
                    y: 0,
                    width: 390,
                    height: 460,
                  }),
                })
              : sel === "#drawer"
                ? stubEl({ hidden: true, querySelector: () => null })
                : sel === "#quests"
                  ? questsEl
                  : stubEl({ innerHTML: "" }),
        querySelectorAll: () => [],
        classList: { add: () => {}, remove: () => {} },
      });
      const unmount = mountMap(
        root as unknown as HTMLElement,
        {
          ...emptyProgress(),
          hometown: { label: "Test Home", lat: home.lat as number, lng: home.lng as number },
          lit: [],
          quests: [],
        },
        {
          go: () => {},
          play: () => {},
          changeHome: () => {},
          save: () => Promise.resolve(),
        },
      );
      // No quests rendered, and the stale id cleared: a fresh mount with
      // quests back shows nothing pre-selected.
      expect(questsEl.innerHTML as string).toContain("No quests here yet");
      unmount();
    } finally {
      g.window = prevWindow;
      g.document = prevDocument;
      g.ResizeObserver = prevRO;
      g.requestAnimationFrame = prevRAF;
      g.cancelAnimationFrame = prevCAF;
    }

    const h3 = mountedSelect();
    expect(h3.questsHtml()).not.toContain("quest--selected");
  });
});

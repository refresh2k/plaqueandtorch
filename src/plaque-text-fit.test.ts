/**
 * Plaque text fit + big view (Nov 21, 2026): every template box sits inside
 * its measured plaque face, inscriptions shrink-to-fit instead of spilling
 * past the face, tapping pops the plaque big full-screen, and the read-while-
 * prep generation window still completes. Node suite with hand-rolled fakes
 * (no DOM library); real rendering is proven headless.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { getMarker } from "./markers.js";
import { fitPlaqueText, PLAQUE_FIT_MIN_PX } from "./views/plaque-fit.js";
import { mountPlaque } from "./views/plaque-view.js";
import { PLAQUE_TEMPLATES, templateFor } from "./views/plaques.js";

// The plaque's generation window kicks off quiz generation on mount —
// stub it (never the network) so these fit tests stay offline and fast.
const { generateQuizMock } = vi.hoisted(() => ({ generateQuizMock: vi.fn() }));

vi.mock("./quiz.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./quiz.js")>()),
  generateQuiz: generateQuizMock,
}));

generateQuizMock.mockResolvedValue({
  questions: [
    { question: "Stubbed Q1?", options: ["a", "b", "c", "d"], correctIndex: 0 },
    { question: "Stubbed Q2?", options: ["a", "b", "c", "d"], correctIndex: 1 },
  ],
  source: "on_device",
  modelNote: "stubbed generation",
});

function pngSize(path: string): { w: number; h: number } {
  const b = readFileSync(path);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

function jpegSize(path: string): { w: number; h: number } {
  const b = readFileSync(path);
  let i = 2;
  while (i + 8 < b.length) {
    if (b[i] !== 0xff) throw new Error(`bad marker at ${i} in ${path}`);
    const kind = b[i + 1];
    // SOF0/SOF1/SOF2 carry dimensions; RSTn/SOI/EOI have no length.
    if (kind >= 0xc0 && kind <= 0xc2) {
      return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
    }
    if (kind === 0x01 || (kind >= 0xd0 && kind <= 0xd9)) {
      i += 2;
      continue;
    }
    i += 2 + b.readUInt16BE(i + 2);
  }
  throw new Error(`no SOF in ${path}`);
}

describe("template boxes sit inside their plaque faces", () => {
  it("pins the reported case: LA-04 Baileys Dam renders on bronze-portrait", () => {
    const la = getMarker("la-04");
    expect(la?.title).toBe("Baileys Dam");
    expect(templateFor(la!).id).toBe("bronze-portrait");
  });

  it("every box is fully inside its measured face rect", () => {
    expect(PLAQUE_TEMPLATES).toHaveLength(4);
    for (const t of PLAQUE_TEMPLATES) {
      expect(t.box.left, `${t.id} left`).toBeGreaterThanOrEqual(t.face.left);
      expect(t.box.top, `${t.id} top`).toBeGreaterThanOrEqual(t.face.top);
      expect(
        t.box.left + t.box.width,
        `${t.id} right`,
      ).toBeLessThanOrEqual(t.face.left + t.face.width);
      expect(
        t.box.top + t.box.height,
        `${t.id} bottom`,
      ).toBeLessThanOrEqual(t.face.top + t.face.height);
    }
  });

  it("every face rect is within the image (0..100%)", () => {
    for (const t of PLAQUE_TEMPLATES) {
      expect(t.face.left).toBeGreaterThanOrEqual(0);
      expect(t.face.top).toBeGreaterThanOrEqual(0);
      expect(t.face.left + t.face.width).toBeLessThanOrEqual(100);
      expect(t.face.top + t.face.height).toBeLessThanOrEqual(100);
    }
  });

  it("shipped art matches the cropped dimensions the boxes were measured for", () => {
    for (const t of PLAQUE_TEMPLATES) {
      const path = resolve("public", t.src);
      const size = t.src.endsWith(".png") ? pngSize(path) : jpegSize(path);
      expect(size, t.id).toEqual(t.size);
    }
  });
});

// ---------------------------------------------------------------------------
// fitPlaqueText with controllable fake metrics
// ---------------------------------------------------------------------------

type Listener = (e: never) => void;

interface StubEl {
  listeners: Map<string, Listener[]>;
  addEventListener: (type: string, fn: Listener) => void;
  removeEventListener: (type: string, fn: Listener) => void;
  fire: (type: string, e?: unknown) => void;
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
    fire: (type: string, e?: unknown) => {
      for (const fn of [...(listeners.get(type) ?? [])])
        (fn as (e: unknown) => void)(e);
    },
    ...over,
  };
}

/** Fake text box whose scroll size scales with the current font size. */
function fakeTextEl(opts: {
  clientW: number;
  clientH: number;
  contentW: number;
  contentH: number;
  basePx: number;
  connected?: boolean;
}): StubEl {
  const el = stubEl({
    style: {} as Record<string, string>,
    isConnected: opts.connected ?? true,
  });
  const size = (): number =>
    Number.parseFloat(
      (el.style as Record<string, string>).fontSize ?? "",
    ) || opts.basePx;
  Object.defineProperties(el, {
    clientWidth: { get: () => opts.clientW, configurable: true },
    clientHeight: { get: () => opts.clientH, configurable: true },
    scrollWidth: {
      get: () => (opts.contentW * size()) / opts.basePx,
      configurable: true,
    },
    scrollHeight: {
      get: () => (opts.contentH * size()) / opts.basePx,
      configurable: true,
    },
  });
  return el;
}

const g = globalThis as unknown as Record<string, unknown>;
const savedGlobals = {
  computed: g.getComputedStyle,
  window: g.window,
  document: g.document,
};

function stubGetComputedStyle(basePx: number): void {
  g.getComputedStyle = (el: unknown) => ({
    // Like a real browser: cleared inline style resolves to the CSS base.
    fontSize:
      (el as { style?: Record<string, string> }).style?.fontSize ||
      `${basePx}px`,
  });
}

afterEach(() => {
  g.getComputedStyle = savedGlobals.computed;
  g.window = savedGlobals.window;
  g.document = savedGlobals.document;
});

describe("fitPlaqueText", () => {
  it("keeps the base size when the text already fits", () => {
    stubGetComputedStyle(20);
    const el = fakeTextEl({
      clientW: 200,
      clientH: 100,
      contentW: 180,
      contentH: 90,
      basePx: 20,
    });
    expect(fitPlaqueText(el as unknown as HTMLElement)).toBe(20);
    expect((el.style as Record<string, string>).fontSize ?? "").toBe("");
  });

  it("shrinks a vertically overflowing inscription until it fits", () => {
    stubGetComputedStyle(20);
    const el = fakeTextEl({
      clientW: 200,
      clientH: 100,
      contentW: 150,
      contentH: 150,
      basePx: 20,
    });
    // 150*s/20 <= 100.5 first holds at s = 13.
    expect(fitPlaqueText(el as unknown as HTMLElement)).toBe(13);
    expect((el.style as Record<string, string>).fontSize).toBe("13px");
  });

  it("shrinks a horizontally overflowing line until it fits", () => {
    stubGetComputedStyle(20);
    const el = fakeTextEl({
      clientW: 100,
      clientH: 100,
      contentW: 150,
      contentH: 60,
      basePx: 20,
    });
    expect(fitPlaqueText(el as unknown as HTMLElement)).toBe(13);
    expect((el.style as Record<string, string>).fontSize).toBe("13px");
  });

  it("restores the base size and scrolls when vertical cannot fit at the floor", () => {
    stubGetComputedStyle(20);
    const el = fakeTextEl({
      clientW: 200,
      clientH: 100,
      contentW: 200,
      contentH: 300,
      basePx: 20,
    });
    // Horizontal fits at base, vertical cannot fit even at the floor:
    // scroll at the readable base size instead of the tiny floor.
    expect(fitPlaqueText(el as unknown as HTMLElement)).toBe(20);
    expect((el.style as Record<string, string>).fontSize ?? "").toBe("");
  });

  it("restores the largest horizontally-fitting size when base overflows", () => {
    stubGetComputedStyle(20);
    const el = fakeTextEl({
      clientW: 100,
      clientH: 100,
      contentW: 150,
      contentH: 400,
      basePx: 20,
    });
    // Vertical cannot fit (400*s/20 <= 100.5 needs s <= 5); horizontal
    // fits at 150*s/20 <= 100.5, first at s = 13.
    expect(fitPlaqueText(el as unknown as HTMLElement)).toBe(13);
    expect((el.style as Record<string, string>).fontSize).toBe("13px");
  });

  it("stops at the floor and never goes below it", () => {
    stubGetComputedStyle(20);
    const el = fakeTextEl({
      clientW: 100,
      clientH: 100,
      contentW: 400,
      contentH: 400,
      basePx: 20,
    });
    // Neither axis can fit above the floor: ends at the floor.
    expect(fitPlaqueText(el as unknown as HTMLElement)).toBe(
      PLAQUE_FIT_MIN_PX,
    );
    expect((el.style as Record<string, string>).fontSize).toBe(
      `${PLAQUE_FIT_MIN_PX}px`,
    );
  });

  it("no-ops when the box has no measurable size yet", () => {
    stubGetComputedStyle(18);
    const el = fakeTextEl({
      clientW: 0,
      clientH: 0,
      contentW: 500,
      contentH: 500,
      basePx: 18,
    });
    expect(fitPlaqueText(el as unknown as HTMLElement)).toBe(18);
    expect((el.style as Record<string, string>).fontSize ?? "").toBe("");
  });
});

// ---------------------------------------------------------------------------
// mountPlaque: big view + generation window, through fakes
// ---------------------------------------------------------------------------

interface PlaqueHarness {
  root: StubEl;
  play: StubEl;
  back: StubEl;
  frame: StubEl;
  frameImg: StubEl;
  text: StubEl;
  win: StubEl;
  appended: StubEl[];
  overlays: StubEl[];
  overlayText: StubEl;
  onPlay: ReturnType<typeof vi.fn>;
  onBack: ReturnType<typeof vi.fn>;
}

function mountPlaqueWithFakes(
  markerId: string,
  opts: { imgComplete?: boolean } = {},
): PlaqueHarness {
  stubGetComputedStyle(18);
  const win = stubEl({});
  const appended: StubEl[] = [];
  const overlays: StubEl[] = [];
  // Tall content: opening the overlay must shrink it to 11px
  // (800*s/22 <= 400.5 first holds at s = 11).
  const overlayText = fakeTextEl({
    clientW: 400,
    clientH: 400,
    contentW: 100,
    contentH: 800,
    basePx: 22,
  });
  const overlayImg = stubEl({ complete: true, naturalWidth: 500 });
  g.window = win;
  g.document = {
    createElement: () => {
      const xBtn = stubEl({});
      const ovFrame = stubEl({
        querySelector: (sel: string) =>
          sel === "img" ? overlayImg : null,
      });
      const ov = stubEl({
        className: "",
        innerHTML: "",
        removed: false,
        remove() {
          ov.removed = true;
        },
        setAttribute: () => {},
        querySelector: (sel: string) => {
          if (sel === ".plaque-focus-x") return xBtn;
          if (sel === ".plaque-text") return overlayText;
          if (sel === ".plaque-frame") return ovFrame;
          return null;
        },
      });
      (ov as Record<string, unknown>).xBtn = xBtn;
      overlays.push(ov);
      return ov;
    },
    body: { appendChild: (el: StubEl) => void appended.push(el) },
  };

  const play = stubEl({});
  const back = stubEl({});
  const frameImg = stubEl({
    complete: opts.imgComplete ?? true,
    naturalWidth: (opts.imgComplete ?? true) ? 500 : 0,
  });
  const frame = stubEl({
    querySelector: (sel: string) => (sel === "img" ? frameImg : null),
  });
  const text = fakeTextEl({
    clientW: 200,
    clientH: 200,
    contentW: 100,
    contentH: 100,
    basePx: 18,
  });
  const root = stubEl({
    innerHTML: "",
    querySelector: (sel: string) => {
      if (sel === "#plaque-play") return play;
      if (sel === "#plaque-back") return back;
      if (sel === ".plaque-frame") return frame;
      if (sel === ".plaque-text") return text;
      return null;
    },
  });

  const onPlay = vi.fn();
  const onBack = vi.fn();
  mountPlaque(
    root as unknown as HTMLElement,
    getMarker(markerId)!,
    onPlay,
    onBack,
  );
  return {
    root,
    play,
    back,
    frame,
    frameImg,
    text,
    win,
    appended,
    overlays,
    overlayText,
    onPlay,
    onBack,
  };
}

describe("plaque big view + generation window", () => {
  it("play still delivers prep (story + quiz) after the plaque renders", async () => {
    const h = mountPlaqueWithFakes("la-04");
    h.play.fire("click");
    await vi.waitFor(() => expect(h.onPlay).toHaveBeenCalled(), 5000);
    const prep = h.onPlay.mock.calls[0]![0] as {
      story: { text: string };
      quiz: { questions: unknown[] };
    };
    expect(prep.story.text.length).toBeGreaterThan(0);
    expect(prep.quiz.questions).toHaveLength(2);
  });

  it("back returns to the map", () => {
    const h = mountPlaqueWithFakes("la-04");
    h.back.fire("click");
    expect(h.onBack).toHaveBeenCalledTimes(1);
  });

  it("tapping the frame opens the full-screen plaque and fits its text", () => {
    const h = mountPlaqueWithFakes("la-04");
    h.frame.fire("click");
    expect(h.appended).toHaveLength(1);
    expect(h.appended[0]!.className).toBe("plaque-focus");
    // The overlay's tall text was fitted at the larger size.
    expect((h.overlayText.style as Record<string, string>).fontSize).toBe(
      "11px",
    );
  });

  it("X dismisses the overlay and the run buttons still work after", async () => {
    const h = mountPlaqueWithFakes("la-04");
    h.frame.fire("click");
    const ov = h.overlays[0]!;
    (ov.xBtn as StubEl).fire("click");
    expect(ov.removed).toBe(true);
    h.play.fire("click");
    await vi.waitFor(() => expect(h.onPlay).toHaveBeenCalled(), 5000);
    h.back.fire("click");
    expect(h.onBack).toHaveBeenCalledTimes(1);
  });

  it("tapping the dim backdrop dismisses; tapping the card does not", () => {
    const h = mountPlaqueWithFakes("la-04");
    h.frame.fire("click");
    const ov = h.overlays[0]!;
    ov.fire("click", { target: stubEl({}) });
    expect(ov.removed).toBe(false);
    ov.fire("click", { target: ov });
    expect(ov.removed).toBe(true);
  });

  it("Escape dismisses; other keys are ignored", () => {
    const h = mountPlaqueWithFakes("la-04");
    h.frame.fire("click");
    const ov = h.overlays[0]!;
    h.win.fire("keydown", { key: "Enter" });
    expect(ov.removed).toBe(false);
    h.win.fire("keydown", { key: "Escape" });
    expect(ov.removed).toBe(true);
  });

  it("the big view stays up until dismissed (no auto-dismiss timer)", async () => {
    const h = mountPlaqueWithFakes("la-04");
    h.frame.fire("click");
    await new Promise((r) => setTimeout(r, 60));
    expect(h.overlays[0]!.removed).toBe(false);
  });

  it("resize refits the text while mounted", () => {
    const h = mountPlaqueWithFakes("la-04");
    // Force an overflow the refit must shrink: tall content driven by the
    // mounted stub's own font size (300*s/18 <= 200.5 first holds at 12).
    Object.defineProperty(h.text, "scrollHeight", {
      get: () => {
        const size =
          Number.parseFloat(
            (h.text.style as Record<string, string>).fontSize ?? "",
          ) || 18;
        return (300 * size) / 18;
      },
    });
    h.win.fire("resize");
    expect((h.text.style as Record<string, string>).fontSize).toBe("12px");
  });

  it("refits when the frame image finishes loading", () => {
    const h = mountPlaqueWithFakes("la-04", { imgComplete: false });
    // Mount-time fit saw fitting content; the load-time layout overflows
    // both axes (300x400 content in a 200x200 box at base 18).
    const sizeNow = (): number =>
      Number.parseFloat(
        (h.text.style as Record<string, string>).fontSize ?? "",
      ) || 18;
    Object.defineProperty(h.text, "scrollHeight", {
      get: () => (400 * sizeNow()) / 18,
    });
    Object.defineProperty(h.text, "scrollWidth", {
      get: () => (300 * sizeNow()) / 18,
    });
    expect(h.frameImg.listeners.get("load")).toHaveLength(1);
    h.frameImg.fire("load");
    // Vertical cannot fit at the floor; horizontal fits at 300*s/18 <=
    // 200.5, first at s = 12. Proves the load handler ran the refit.
    expect((h.text.style as Record<string, string>).fontSize).toBe("12px");
  });

  it("resize listener removes itself once the text detaches", () => {
    const h = mountPlaqueWithFakes("la-04");
    expect(h.win.listeners.get("resize")).toHaveLength(1);
    h.text.isConnected = false;
    h.win.fire("resize");
    expect(h.win.listeners.get("resize") ?? []).toHaveLength(0);
  });
});

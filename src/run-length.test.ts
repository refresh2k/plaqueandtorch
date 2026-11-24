import { afterEach, describe, expect, it, vi } from "vitest";
import { createRun, PLAYER_X, stepRun, type RunState } from "./engine.js";
import { NARRATION_END_TAIL_S, RUN_BACKSTOP_S } from "./game-config.js";
import { getMarker } from "./markers.js";
import { estimateNarrationS } from "./narrator.js";
import type { GeneratedQuiz, Marker, StoryScript } from "./types.js";
import { mountGame, type RunContext } from "./views/game-view.js";

// Regression: James's ms-09 (Bluff Park, Natchez) run cut the 43.01 s
// narration off mid-sentence at 35 s. The run must last as long as the
// narration plus the end tail: a ~43 s file gets a ~45 s run that sails
// past 35 s and reaches the quiz ~1 s after the narration resolves.

describe("run lasts as long as the narration (ms-09 regression)", () => {
  it("sizes ms-09 from its 43.01 s file, not the word count", () => {
    // A short script for a file marker still sizes from the file.
    expect(estimateNarrationS("a short script", "ms-09")).toBe(45.01);
    expect(estimateNarrationS("a short script", "ms-09")).toBeGreaterThan(35);
  });

  it("a 45 s engine run does not end at 35 s, only at the backstop", () => {
    const s = createRun(7, estimateNarrationS("a short script", "ms-09"));
    s.obstacles = [];
    s.stars = [];
    for (let t = 0; t < 40; t += 1 / 60) stepRun(s, 1 / 60);
    expect(s.t).toBeGreaterThan(35);
    expect(s.status).toBe("running");
    for (let t = 0; t < 40; t += 1 / 60) stepRun(s, 1 / 60);
    expect(s.t).toBeGreaterThanOrEqual(RUN_BACKSTOP_S);
    expect(s.status).toBe("survived");
  });
});

const { narrateMock, stopNarrationMock, mockState } = vi.hoisted(() => ({
  narrateMock: vi.fn(),
  stopNarrationMock: vi.fn(),
  mockState: { kind: "narration-file", gen: 0 },
}));

// The run start kicks off the attempt's quiz generation in the background
// (Run X8) — stub it (never the network) so these length tests assert
// narration sizing, not the quiz flight.
const { generateQuizMock } = vi.hoisted(() => ({ generateQuizMock: vi.fn() }));

vi.mock("./quiz.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./quiz.js")>()),
  generateQuiz: generateQuizMock,
}));

// Controllable narration voice, but the REAL span sizing: the game view
// must pass the marker id through so the file duration sizes the run.
vi.mock("./narrator.js", async (importOriginal) => {
  const orig = await importOriginal<typeof import("./narrator.js")>();
  return {
    ...orig,
    narratorKind: () => mockState.kind,
    narrate: narrateMock,
    narrationGeneration: () => mockState.gen,
    stopNarration: stopNarrationMock,
    primeNarration: () => {},
  };
});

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

/** No-op 2d context: renderRun draws frames against it. */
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

interface Deferred {
  promise: Promise<string>;
  resolve: (v: string) => void;
}

function deferred(): Deferred {
  let resolve!: (v: string) => void;
  const promise = new Promise<string>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

interface LengthHarness {
  narrations: Deferred[];
  runFrames: (n: number) => void;
  status: () => string;
  runT: () => number;
  runTarget: () => number;
  rigStars: (taken: number, presented: number) => void;
  clearObstacles: () => void;
  clock: () => string;
  survivedCalls: () => number;
  cleanup: () => void;
}

function mountLengthGame(): LengthHarness {
  mockState.kind = "narration-file";
  mockState.gen = 0;
  const narrations: Deferred[] = [];
  narrateMock.mockImplementation(() => {
    const d = deferred();
    narrations.push(d);
    return d.promise;
  });
  stopNarrationMock.mockImplementation(() => {
    mockState.gen++;
  });

  const g = globalThis as unknown as Record<string, unknown>;
  const prevWindow = g.window;
  const prevDocument = g.document;
  const prevRAF = g.requestAnimationFrame;
  const prevCAF = g.cancelAnimationFrame;
  const fakeWindow = {
    addEventListener: () => {},
    removeEventListener: () => {},
    setTimeout: (fn: () => void) => {
      fn();
      return 0;
    },
  };
  g.window = fakeWindow;
  g.document = {
    fullscreenEnabled: false,
    fullscreenElement: null,
    documentElement: { classList: { add: () => {}, remove: () => {} } },
    defaultView: fakeWindow,
    activeElement: null,
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  const rafCbs: FrameRequestCallback[] = [];
  g.requestAnimationFrame = (cb: FrameRequestCallback): number => {
    rafCbs.push(cb);
    return rafCbs.length;
  };
  g.cancelAnimationFrame = () => {};

  const ctx = fakeCtx();
  const clock = { textContent: "" };
  const stars = { textContent: "" };
  const hint = { textContent: "" };
  const sub = { textContent: "" };
  const narrLine = { textContent: "" };
  const retry = stubEl({ hidden: true, scrollIntoView: () => {} });
  const quit = stubEl({});
  const bySelector: Record<string, unknown> = {
    "#game-panel": stubEl({
      setAttribute: () => {},
      scrollIntoView: () => {},
      focus: () => {},
      blur: () => {},
    }),
    "#game-canvas": { width: 0, height: 0, getContext: () => ctx },
    "#game-clock": clock,
    "#game-stars": stars,
    "#game-hint": hint,
    "#game-sub": sub,
    "#narr-line": narrLine,
    "#game-story": { innerHTML: "" },
    "#game-retry": retry,
    "#game-quit": quit,
  };
  const root = stubEl({
    innerHTML: "",
    querySelector: (sel: string) => bySelector[sel] ?? null,
  });

  const marker = getMarker("ms-09") as Marker;
  const story: StoryScript = {
    text: "A short script that the word estimate would size at the minimum.",
    wordCount: 12,
    source: "on_device",
    modelNote: "local fallback",
  };
  const quiz = {
    questions: [
      { question: "Q1?", options: ["a", "b", "c", "d"], correctIndex: 0 },
      { question: "Q2?", options: ["a", "b", "c", "d"], correctIndex: 1 },
    ],
    source: "on_device",
    modelNote: "local fallback",
  } as unknown as GeneratedQuiz;
  const run: RunContext = {
    marker,
    story,
    quiz,
    attempt: 0,
    quizSalt: "test-salt-a",
  };
  const onSurvived = vi.fn();
  const cleanupGame = mountGame(
    root as unknown as HTMLElement,
    run,
    onSurvived,
    () => {},
  );

  const hook = (): RunState =>
    (fakeWindow as unknown as { __ptGame: { state: () => RunState } })
      .__ptGame.state();

  let now = 1000;
  const step = (): void => {
    const cb = rafCbs.shift();
    if (!cb) return;
    now += 100;
    cb(now);
  };
  return {
    narrations,
    runFrames: (n: number) => {
      for (let i = 0; i < n; i++) step();
    },
    status: () => hook().status,
    runT: () => hook().t,
    runTarget: () => hook().targetS,
    rigStars: (taken: number, presented: number) => {
      const st = hook();
      st.stars.forEach((s, i) => {
        if (i < presented) {
          s.x = PLAYER_X - 50 - i * 2;
          s.taken = i < taken;
        } else {
          s.x = PLAYER_X + 8000;
          s.taken = false;
        }
      });
      st.starsCollected = taken;
    },
    clearObstacles: () => {
      hook().obstacles = [];
    },
    clock: () => clock.textContent,
    survivedCalls: () => onSurvived.mock.calls.length,
    cleanup: () => {
      cleanupGame();
      g.window = prevWindow;
      g.document = prevDocument;
      g.requestAnimationFrame = prevRAF;
      g.cancelAnimationFrame = prevCAF;
    },
  };
}

const lengthHarnesses: LengthHarness[] = [];
const lengthStubQuiz = {
  questions: [
    { question: "Stub Q1?", options: ["a", "b", "c", "d"], correctIndex: 0 },
    { question: "Stub Q2?", options: ["a", "b", "c", "d"], correctIndex: 1 },
  ],
  source: "on_device",
  modelNote: "stubbed generation",
} as unknown as GeneratedQuiz;
generateQuizMock.mockResolvedValue(lengthStubQuiz);
afterEach(() => {
  while (lengthHarnesses.length > 0) lengthHarnesses.pop()!.cleanup();
  vi.clearAllMocks();
  generateQuizMock.mockResolvedValue(lengthStubQuiz);
});

const flush = async (): Promise<void> => {
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
};

describe("ms-09 game-view run (file-sized span, narration finish + tail)", () => {
  it("runs past 35 s and ends ~1 s after the narration resolves", async () => {
    const h = mountLengthGame();
    lengthHarnesses.push(h);
    // The file sizes the span (43.01 + 2 tail), not the 12-word script.
    expect(h.runTarget()).toBe(45.01);
    h.clearObstacles();
    h.runFrames(5);
    expect(h.clock()).toContain("/ ~45s");
    // Each frame advances 0.05 s of run time: 800 frames ≈ 40 s.
    h.runFrames(800);
    expect(h.runT()).toBeGreaterThan(35);
    expect(h.status()).toBe("running");
    expect(h.survivedCalls()).toBe(0);
    // The narration ending — not a cap — finishes the run into the quiz,
    // after the tail: total length is audio duration plus the tail.
    h.rigStars(17, 20);
    const tAtResolve = h.runT();
    h.narrations[0]!.resolve("narration-file");
    await flush();
    expect(h.survivedCalls()).toBe(0);
    expect(h.status()).toBe("running");
    h.runFrames(25);
    await flush();
    expect(h.survivedCalls()).toBe(1);
    expect(h.status()).toBe("running");
    expect(h.runT() - tAtResolve).toBeCloseTo(NARRATION_END_TAIL_S, 1);
  });
});

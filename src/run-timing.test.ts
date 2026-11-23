import { afterEach, describe, expect, it, vi } from "vitest";
import { PLAYER_X, type RunState } from "./engine.js";
import { DEMO_MARKERS } from "./markers.js";
import type { GeneratedQuiz, Marker, StoryScript } from "./types.js";
import { mountGame, type RunContext } from "./views/game-view.js";

const { narrateMock, stopNarrationMock, mockState } = vi.hoisted(() => ({
  narrateMock: vi.fn(),
  stopNarrationMock: vi.fn(),
  mockState: { kind: "web-speech", span: 20, gen: 0 },
}));

vi.mock("./narrator.js", () => ({
  narratorKind: () => mockState.kind,
  narrate: narrateMock,
  narrationGeneration: () => mockState.gen,
  estimateNarrationS: () => mockState.span,
  stopNarration: stopNarrationMock,
  primeNarration: () => {},
}));

// Retry regenerates the quiz in the background — these timing tests stub
// generation (never the network) so they stay offline and instant.
const { generateQuizMock } = vi.hoisted(() => ({ generateQuizMock: vi.fn() }));

vi.mock("./quiz.js", () => ({
  generateQuiz: generateQuizMock,
}));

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

interface TimingHarness {
  /** One controllable narration per startRun, in order. */
  narrations: Deferred[];
  runFrames: (n: number) => void;
  runUntilSettled: () => string;
  status: () => string;
  runT: () => number;
  obstacleX: (i: number) => number;
  rigStars: (taken: number, presented: number) => void;
  clearObstacles: () => void;
  clickRetry: () => void;
  clock: () => string;
  stars: () => string;
  hint: () => string;
  sub: () => string;
  narrLine: () => string;
  retryVisible: () => boolean;
  survivedCalls: () => number;
  cleanup: () => void;
}

function mountGameWithTiming(opts: { kind?: string } = {}): TimingHarness {
  mockState.kind = opts.kind ?? "web-speech";
  mockState.span = 20;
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
    "#game-retry": retry,
    "#game-quit": quit,
  };
  const root = stubEl({
    innerHTML: "",
    querySelector: (sel: string) => bySelector[sel] ?? null,
  });

  const marker = DEMO_MARKERS[0] as Marker;
  const story: StoryScript = {
    text: "A long time ago in the bayou the torch was lit and the story began.",
    wordCount: 15,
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
  const run: RunContext = { marker, story, quiz, attempt: 0 };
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
    runUntilSettled: () => {
      for (let i = 0; i < 3000; i++) {
        if (rafCbs.length === 0) break;
        step();
        if (hook().status !== "running") return hook().status;
      }
      return hook().status;
    },
    status: () => hook().status,
    runT: () => hook().t,
    obstacleX: (i: number) => hook().obstacles[i]?.x ?? -1,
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
    clickRetry: () => {
      retry.fire("click", {} as never);
    },
    clock: () => clock.textContent,
    stars: () => stars.textContent,
    hint: () => hint.textContent,
    sub: () => sub.textContent,
    narrLine: () => narrLine.textContent,
    retryVisible: () => (retry.hidden as boolean) === false,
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

const timingHarnesses: TimingHarness[] = [];
const stubQuiz = {
  questions: [
    { question: "Fresh Q1?", options: ["a", "b", "c", "d"], correctIndex: 0 },
    { question: "Fresh Q2?", options: ["a", "b", "c", "d"], correctIndex: 1 },
  ],
  source: "on_device",
  modelNote: "stubbed regeneration",
} as unknown as GeneratedQuiz;
generateQuizMock.mockResolvedValue(stubQuiz);

afterEach(() => {
  while (timingHarnesses.length > 0) timingHarnesses.pop()!.cleanup();
  vi.clearAllMocks();
  generateQuizMock.mockResolvedValue(stubQuiz);
});

function mountedTiming(opts: { kind?: string } = {}): TimingHarness {
  const h = mountGameWithTiming(opts);
  timingHarnesses.push(h);
  return h;
}

const flush = async (): Promise<void> => {
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
};

describe("run timed to the narration", () => {
  it("ends the run when the narration promise resolves — no silent tail", async () => {
    const h = mountedTiming();
    h.runFrames(20);
    expect(h.status()).toBe("running");
    const tAtResolve = h.runT();
    h.rigStars(17, 20);
    h.narrations[0]!.resolve("web-speech");
    await flush();
    expect(h.survivedCalls()).toBe(1);
    expect(h.retryVisible()).toBe(false);
    // The run ended on the narration: zero run time passed since.
    expect(h.runT()).toBe(tAtResolve);
  });

  it("85% exactly reaches the quiz, below fails onto Run it back", async () => {
    const pass = mountedTiming();
    pass.runFrames(20);
    pass.rigStars(17, 20);
    pass.narrations[0]!.resolve("web-speech");
    await flush();
    expect(pass.survivedCalls()).toBe(1);
    expect(pass.retryVisible()).toBe(false);

    const fail = mountedTiming();
    fail.runFrames(20);
    fail.rigStars(16, 20);
    fail.narrations[0]!.resolve("web-speech");
    await flush();
    expect(fail.survivedCalls()).toBe(0);
    expect(fail.status()).toBe("failed");
    expect(fail.retryVisible()).toBe(true);
    expect(fail.hint()).toContain("Short of stars");
    expect(fail.narrLine()).toContain("need 85%");
  });

  it("a crash still fails, and the late narration can't rescue it", async () => {
    const h = mountedTiming();
    expect(h.runUntilSettled()).toBe("crashed");
    expect(h.retryVisible()).toBe(true);
    expect(h.hint()).toContain("Crashed");
    h.narrations[0]!.resolve("web-speech");
    await flush();
    expect(h.survivedCalls()).toBe(0);
    expect(h.status()).toBe("crashed");
  });

  it("a stale narration resolving late never ends the new run", async () => {
    const h = mountedTiming();
    expect(h.runUntilSettled()).toBe("crashed");
    expect(h.narrations).toHaveLength(1);
    h.clickRetry();
    expect(h.narrations).toHaveLength(2);
    expect(h.status()).toBe("running");
    // The dead run's narration resolves after the restart: ignored.
    h.narrations[0]!.resolve("web-speech");
    await flush();
    expect(h.status()).toBe("running");
    expect(h.survivedCalls()).toBe(0);
    // The live run's own narration still ends it.
    h.runFrames(10);
    h.rigStars(17, 20);
    h.narrations[1]!.resolve("web-speech");
    await flush();
    expect(h.survivedCalls()).toBe(1);
  });

  it("retry replays the whole run on a fresh seed", () => {
    const h = mountedTiming();
    const firstX = h.obstacleX(1);
    expect(h.runUntilSettled()).toBe("crashed");
    h.clickRetry();
    expect(h.status()).toBe("running");
    expect(h.runT()).toBeLessThan(1);
    expect(h.retryVisible()).toBe(false);
    expect(h.obstacleX(1)).not.toBe(firstX);
    expect(narrateMock).toHaveBeenCalledTimes(2);
  });

  it("shows collected/total against the 85% bar and a story clock", () => {
    const h = mountedTiming();
    h.runFrames(5);
    expect(h.stars()).toContain("★");
    expect(h.stars()).toContain("85%");
    expect(h.sub()).toContain("collect 85% of the stars before the story ends");
    expect(h.sub()).not.toContain("survive 35s");
    // The clock tracks the sized story span, not a fixed 35s countdown.
    expect(h.clock()).toContain("/ ~20s");
    expect(h.clock()).not.toContain("35");
  });

  it("silent runs (no voice) play out their sized span instead", async () => {
    const h = mountedTiming({ kind: "silent" });
    h.runFrames(5);
    // The silent narration resolves at once — the run ignores it.
    h.narrations[0]!.resolve("silent");
    await flush();
    expect(h.status()).toBe("running");
    expect(h.survivedCalls()).toBe(0);
    // No crash possible, 85% rigged: the span end scores a pass.
    h.clearObstacles();
    h.rigStars(17, 20);
    h.runUntilSettled();
    expect(h.survivedCalls()).toBe(1);
    expect(h.runT()).toBeGreaterThanOrEqual(20);
  });

  it("the 75s backstop scores a run the narration never finishes", () => {
    const h = mountedTiming();
    h.clearObstacles();
    // Narration stays pending forever; the backstop ends and scores it.
    // Sprinting grabs only the ground trails — far short of 85%.
    expect(h.runUntilSettled()).toBe("failed");
    expect(h.survivedCalls()).toBe(0);
    expect(h.retryVisible()).toBe(true);
    expect(h.hint()).toContain("Short of stars");
    expect(h.runT()).toBeGreaterThanOrEqual(75);
  });
});

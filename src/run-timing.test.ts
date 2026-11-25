import { afterEach, describe, expect, it, vi } from "vitest";
import { GROUND_Y, PLAYER_X, type RunState } from "./engine.js";
import { NARRATION_END_TAIL_S } from "./game-config.js";
import { DEMO_MARKERS } from "./markers.js";
import type { GeneratedQuiz, Marker, StoryScript } from "./types.js";
import {
  buildRetryRun,
  mountGame,
  type GameViewOptions,
  type RunContext,
  type RunRecap,
} from "./views/game-view.js";
import { buildQuizLocally, type GenerateQuizOptions } from "./quiz.js";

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
// generation (never the network) so they stay offline and instant. The
// run-start kick-off and story-end consume (Run X8) run for real.
const { generateQuizMock } = vi.hoisted(() => ({ generateQuizMock: vi.fn() }));

vi.mock("./quiz.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./quiz.js")>()),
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
  hoverAheadStars: (n: number) => void;
  dropObstacleOnPlayer: () => void;
  clearObstacles: () => void;
  clickRetry: () => void;
  clock: () => string;
  stars: () => string;
  hint: () => string;
  sub: () => string;
  narrLine: () => string;
  storyBadge: () => string;
  targetS: () => number;
  retryVisible: () => boolean;
  survivedCalls: () => number;
  survivedQuiz: () => GeneratedQuiz | undefined;
  survivedRecap: () => RunRecap | undefined;
  cleanup: () => void;
}

interface TimingMountOptions {
  kind?: string;
  /** Override the default attempt-0 run (quiz, quizPromise, attempt). */
  run?: Partial<RunContext>;
  /** Game-view options (e.g. the story-end quiz wait override). */
  gameOpts?: GameViewOptions;
}

function mountGameWithTiming(opts: TimingMountOptions = {}): TimingHarness {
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
  const storyBadge = { innerHTML: "" };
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
    "#game-story": storyBadge,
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
  const run: RunContext = {
    marker,
    story,
    quiz,
    attempt: 0,
    quizSalt: "test-salt-a",
    ...opts.run,
  };
  const onSurvived = vi.fn();
  const cleanupGame = mountGame(
    root as unknown as HTMLElement,
    run,
    onSurvived,
    () => {},
    opts.gameOpts,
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
    hoverAheadStars: (n: number) => {
      // Park n uncollected stars just ahead of the pickup line, high on
      // the jump arc where the sprinting player can't collect them: the
      // tail scrolls them into the presented set as uncollected misses.
      const st = hook();
      let placed = 0;
      for (const s of st.stars) {
        if (placed >= n) break;
        if (s.x <= PLAYER_X + 1000) continue;
        s.x = PLAYER_X + 100 + placed * 15;
        s.y = GROUND_Y - 232;
        s.taken = false;
        placed++;
      }
    },
    dropObstacleOnPlayer: () => {
      hook().obstacles.push({
        x: PLAYER_X - 10,
        w: 30,
        h: 50,
        kind: 0,
        passed: false,
      });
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
    storyBadge: () => storyBadge.innerHTML,
    targetS: () => hook().targetS,
    retryVisible: () => (retry.hidden as boolean) === false,
    survivedCalls: () => onSurvived.mock.calls.length,
    survivedQuiz: () =>
      onSurvived.mock.calls[onSurvived.mock.calls.length - 1]?.[0] as
        | GeneratedQuiz
        | undefined,
    survivedRecap: () =>
      onSurvived.mock.calls[onSurvived.mock.calls.length - 1]?.[1] as
        | RunRecap
        | undefined,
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

function mountedTiming(opts: TimingMountOptions = {}): TimingHarness {
  const h = mountGameWithTiming(opts);
  timingHarnesses.push(h);
  return h;
}

const flush = async (): Promise<void> => {
  await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
};

/** Resolve a run's narration, then play out the end tail into the quiz. */
const endNarration = async (h: TimingHarness, i = 0): Promise<void> => {
  h.narrations[i]!.resolve("web-speech");
  await flush();
  // 25 frames × 0.05 s clear the 1 s tail; spare frames no-op.
  h.runFrames(25);
  await flush();
};

describe("run timed to the narration", () => {
  it("plays ~1 s past the narration end, then reaches the quiz", async () => {
    expect(NARRATION_END_TAIL_S).toBe(1);
    const h = mountedTiming();
    h.runFrames(20);
    h.clearObstacles();
    h.rigStars(17, 20);
    const tAtResolve = h.runT();
    h.narrations[0]!.resolve("web-speech");
    await flush();
    // The quiz does NOT appear at narration end — the run plays on.
    expect(h.survivedCalls()).toBe(0);
    expect(h.status()).toBe("running");
    expect(h.retryVisible()).toBe(false);
    // Half a tail in: still playing, still no quiz.
    h.runFrames(10);
    expect(h.survivedCalls()).toBe(0);
    expect(h.status()).toBe("running");
    // Past the tail: the quiz appears, ~1 s after the voice stopped.
    h.runFrames(15);
    await flush();
    expect(h.survivedCalls()).toBe(1);
    expect(h.retryVisible()).toBe(false);
    expect(h.runT() - tAtResolve).toBeCloseTo(NARRATION_END_TAIL_S, 1);
  });

  it("stars presented during the tail can't turn a narration-end pass into a fail", async () => {
    const h = mountedTiming();
    h.runFrames(20);
    h.clearObstacles();
    h.rigStars(17, 20);
    // 17/20 is exactly the 85% bar at narration end. Three more stars
    // hover just ahead: the tail scrolls them into range uncollected,
    // which would score 17/23 live — the snapshot holds the pass.
    h.hoverAheadStars(3);
    await endNarration(h);
    expect(h.survivedCalls()).toBe(1);
    expect(h.status()).toBe("running");
    expect(h.retryVisible()).toBe(false);
  });

  it("a crash during the tail can't fail a run that passed at narration end", async () => {
    const h = mountedTiming();
    h.runFrames(20);
    h.clearObstacles();
    h.rigStars(17, 20);
    h.narrations[0]!.resolve("web-speech");
    await flush();
    expect(h.status()).toBe("running");
    expect(h.survivedCalls()).toBe(0);
    h.dropObstacleOnPlayer();
    h.runFrames(25);
    await flush();
    expect(h.survivedCalls()).toBe(1);
    expect(h.status()).toBe("running");
    expect(h.retryVisible()).toBe(false);
  });

  it("85% exactly reaches the quiz, below fails onto Run it back", async () => {
    const pass = mountedTiming();
    pass.runFrames(20);
    pass.clearObstacles();
    pass.rigStars(17, 20);
    await endNarration(pass);
    expect(pass.survivedCalls()).toBe(1);
    expect(pass.retryVisible()).toBe(false);

    const fail = mountedTiming();
    fail.runFrames(20);
    fail.clearObstacles();
    fail.rigStars(16, 20);
    await endNarration(fail);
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
    // The live run's own narration still ends it (after the tail).
    h.runFrames(10);
    h.clearObstacles();
    h.rigStars(17, 20);
    await endNarration(h, 1);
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

describe("background attempt quiz (Run X8)", () => {
  const readyQuiz = {
    questions: [
      { question: "Ready Q1?", options: ["a", "b", "c", "d"], correctIndex: 2 },
      { question: "Ready Q2?", options: ["a", "b", "c", "d"], correctIndex: 3 },
    ],
    source: "on_device",
    modelNote: "ready flight",
  } as unknown as GeneratedQuiz;

  it("starting a run kicks off that attempt's quiz generation in the background", async () => {
    let resolveQuiz!: (q: GeneratedQuiz) => void;
    generateQuizMock.mockReturnValueOnce(
      new Promise<GeneratedQuiz>((r) => {
        resolveQuiz = r;
      }),
    );
    // No flight from prep (it failed outright): the run start kicks off
    // attempt 0's generation at once, fire-and-forget.
    const h = mountedTiming();
    expect(generateQuizMock).toHaveBeenCalledTimes(1);
    expect(generateQuizMock).toHaveBeenCalledWith(DEMO_MARKERS[0], {
      attempt: 0,
      salt: "test-salt-a",
    });
    // The run plays while the flight is still in flight — the start
    // never waited on it.
    h.runFrames(10);
    expect(h.status()).toBe("running");
    // The flight lands mid-run and the run adopts it — no story-end wait.
    resolveQuiz(stubQuiz);
    await flush();
    h.clearObstacles();
    h.rigStars(17, 20);
    await endNarration(h);
    expect(h.survivedCalls()).toBe(1);
    expect(h.survivedQuiz()).toBe(stubQuiz);
    expect(generateQuizMock).toHaveBeenCalledTimes(1);
  });

  it("story end with the attempt's quiz already ready uses it, starting nothing new", async () => {
    const h = mountedTiming({ run: { quizPromise: Promise.resolve(readyQuiz) } });
    // Adopted, not re-kicked: prep (or the retry path) already flew it.
    expect(generateQuizMock).not.toHaveBeenCalled();
    h.runFrames(10);
    await flush();
    h.clearObstacles();
    h.rigStars(17, 20);
    await endNarration(h);
    expect(h.survivedCalls()).toBe(1);
    expect(h.survivedQuiz()).toBe(readyQuiz);
    // The quiz screen only reads the slot — never a new generation.
    expect(generateQuizMock).not.toHaveBeenCalled();
  });

  it("story end with generation still in flight falls back to the local quiz within the bound", async () => {
    const h = mountedTiming({
      run: { quizPromise: new Promise<GeneratedQuiz>(() => {}) },
      gameOpts: { quizTimeoutMs: 20 },
    });
    h.runFrames(10);
    h.clearObstacles();
    h.rigStars(17, 20);
    h.narrations[0]!.resolve("web-speech");
    await flush();
    // The tail plays first — the quiz wait starts when it ends.
    expect(h.survivedCalls()).toBe(0);
    const start = Date.now();
    h.runFrames(25);
    // Held briefly on the flight — then the bound trips, never a hang.
    expect(h.hint()).toContain("Preparing fresh questions");
    expect(h.survivedCalls()).toBe(0);
    await new Promise((r) => setTimeout(r, 60));
    expect(h.survivedCalls()).toBe(1);
    expect(Date.now() - start).toBeLessThan(2000);
    const quiz = h.survivedQuiz()!;
    expect(quiz.questions).toHaveLength(2);
    expect(quiz.modelNote).toBe("local generator");
    expect(generateQuizMock).not.toHaveBeenCalled();
  });

  it("retry start kicks off the next attempt's generation with the advanced seed", async () => {
    const marker = DEMO_MARKERS[0] as Marker;
    const base: RunContext = {
      marker,
      story: {
        text: "A long time ago in the bayou the torch was lit.",
        wordCount: 11,
        source: "on_device",
        modelNote: "test",
      },
      quiz: buildQuizLocally(marker, { attempt: 0, salt: "salt-a" }),
      attempt: 0,
      quizSalt: "salt-a",
    };
    let resolveFresh!: (q: GeneratedQuiz) => void;
    const freshFlight = new Promise<GeneratedQuiz>((r) => {
      resolveFresh = r;
    });
    const generate = vi.fn(() => freshFlight);
    const retry = buildRetryRun(base, generate, "salt-b");
    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate).toHaveBeenCalledWith(marker, {
      attempt: 1,
      salt: "salt-b",
    });
    expect(retry.attempt).toBe(1);
    expect(retry.quizSalt).toBe("salt-b");

    // The retry run adopts the advanced flight — no second kick-off.
    const h = mountedTiming({
      run: {
        quiz: retry.quiz,
        quizPromise: retry.quizPromise,
        attempt: retry.attempt,
        quizSalt: retry.quizSalt,
      },
    });
    expect(generateQuizMock).not.toHaveBeenCalled();
    h.runFrames(10);
    resolveFresh(stubQuiz);
    await flush();
    h.clearObstacles();
    h.rigStars(17, 20);
    await endNarration(h);
    // Fresh quiz for the new attempt — not the failed run's questions.
    expect(h.survivedCalls()).toBe(1);
    expect(h.survivedQuiz()).toBe(stubQuiz);
    expect(h.survivedQuiz()).not.toBe(base.quiz);
  });
});

describe("per-start quiz salt + late story adoption", () => {
  /** Real local generation per call, so salts produce distinct quizzes. */
  function mockLocalGeneration(): void {
    generateQuizMock.mockImplementation(
      async (m: Marker, o: GenerateQuizOptions) => buildQuizLocally(m, o),
    );
  }

  it("crash restart serves a different quiz than the crashed run", async () => {
    mockLocalGeneration();
    const marker = DEMO_MARKERS[0] as Marker;
    const crashedQuiz = buildQuizLocally(marker, { attempt: 0, salt: "salt-a" });
    const h = mountedTiming({
      run: {
        quiz: crashedQuiz,
        quizPromise: Promise.resolve(crashedQuiz),
        quizSalt: "salt-a",
        attempt: 0,
      },
      gameOpts: { quizTimeoutMs: 20, mintSalt: () => "salt-b" },
    });
    expect(h.runUntilSettled()).toBe("crashed");
    h.clickRetry();
    // The restart kicks a new flight salted for this start — same
    // attempt, fresh salt — and adopts it while playing.
    expect(generateQuizMock).toHaveBeenCalledWith(marker, {
      attempt: 0,
      salt: "salt-b",
    });
    await flush();
    h.clearObstacles();
    h.rigStars(17, 20);
    await endNarration(h, 1);
    expect(h.survivedCalls()).toBe(1);
    expect(h.survivedQuiz()).toEqual(
      buildQuizLocally(marker, { attempt: 0, salt: "salt-b" }),
    );
    expect(h.survivedQuiz()).not.toEqual(crashedQuiz);
  });

  it("failed-quiz retry presents the fresh flight, never the failed quiz", async () => {
    const marker = DEMO_MARKERS[0] as Marker;
    const failedQuiz = buildQuizLocally(marker, { attempt: 0, salt: "salt-a" });
    const base: RunContext = {
      marker,
      story: {
        text: "A long time ago in the bayou the torch was lit.",
        wordCount: 11,
        source: "on_device",
        modelNote: "test",
      },
      quiz: failedQuiz,
      attempt: 0,
      quizSalt: "salt-a",
    };
    // The quiz-fail exit: buildRetryRun mints the retry's start.
    const retry = buildRetryRun(
      base,
      async (m, o) => buildQuizLocally(m, o),
      "salt-b",
    );
    const h = mountedTiming({
      run: {
        quiz: retry.quiz,
        quizPromise: retry.quizPromise,
        attempt: retry.attempt,
        quizSalt: retry.quizSalt,
      },
      gameOpts: { quizTimeoutMs: 20 },
    });
    h.runFrames(10);
    await flush();
    h.clearObstacles();
    h.rigStars(17, 20);
    await endNarration(h);
    // The adoption path end to end: the presented quiz is the fresh
    // flight's result for the retry's salt — not the failed quiz.
    expect(generateQuizMock).not.toHaveBeenCalled();
    expect(h.survivedCalls()).toBe(1);
    expect(h.survivedQuiz()).toEqual(
      buildQuizLocally(marker, { attempt: 1, salt: "salt-b" }),
    );
    expect(h.survivedQuiz()).not.toBe(failedQuiz);
    expect(h.survivedQuiz()).not.toEqual(failedQuiz);
  });

  it("late story adoption swaps the display, never the sizing", async () => {
    let resolveStory!: (s: StoryScript) => void;
    const storyFlight = new Promise<StoryScript>((r) => {
      resolveStory = r;
    });
    const h = mountedTiming({ run: { storyPromise: storyFlight } });
    const sizedSpan = h.targetS();
    expect(h.narrLine()).toContain("bayou");
    h.runFrames(5);
    resolveStory({
      text: "A brand new Nano story about the marker, freshly written mid-run.",
      wordCount: 12,
      source: "on_device",
      modelNote: "Gemini Nano",
    });
    await flush();
    h.runFrames(5);
    // The real story lands in the display and the badge…
    expect(h.narrLine()).toContain("freshly written mid-run");
    expect(h.storyBadge()).toContain("Gemini Nano");
    // …while sizing stays locked to the start story's span.
    expect(h.targetS()).toBe(sizedSpan);
  });

  it("a late story never clobbers the run-it-back message", async () => {
    let resolveStory!: (s: StoryScript) => void;
    const storyFlight = new Promise<StoryScript>((r) => {
      resolveStory = r;
    });
    const h = mountedTiming({ run: { storyPromise: storyFlight } });
    expect(h.runUntilSettled()).toBe("crashed");
    expect(h.narrLine()).toContain("torch dropped");
    resolveStory({
      text: "A brand new Nano story about the marker, freshly written mid-run.",
      wordCount: 12,
      source: "on_device",
      modelNote: "Gemini Nano",
    });
    await flush();
    expect(h.narrLine()).toContain("torch dropped");
  });

  it("a failed late story leaves the start story standing", async () => {
    const h = mountedTiming({
      run: { storyPromise: Promise.reject(new Error("story down")) },
    });
    const startQuote = h.narrLine();
    h.runFrames(5);
    await flush();
    expect(h.narrLine()).toBe(startQuote);
    expect(h.status()).toBe("running");
  });
});

describe("end-of-run recap (desktop quiz stage)", () => {
  it("passes the finished score snapshot alongside the quiz", async () => {
    const h = mountedTiming();
    h.runFrames(20);
    h.clearObstacles();
    h.rigStars(17, 20);
    await endNarration(h);
    expect(h.survivedCalls()).toBe(1);
    // Tailed finish: the snapshot is the narration-end score, not the
    // live total — the same values the HUD showed at the finish.
    expect(h.survivedRecap()).toEqual({
      collected: 17,
      total: 20,
      passPct: 85,
      timeS: expect.any(Number),
      attempt: 0,
    });
  });
});

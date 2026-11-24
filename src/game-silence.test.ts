import { afterEach, describe, expect, it, vi } from "vitest";
import { DEMO_MARKERS } from "./markers.js";
import type { GeneratedQuiz, Marker, StoryScript } from "./types.js";
import { mountGame, type RunContext } from "./views/game-view.js";

const { narrateMock, stopNarrationMock, primeNarrationMock } = vi.hoisted(
  () => ({
    narrateMock: vi.fn(async () => "web-speech"),
    stopNarrationMock: vi.fn(),
    primeNarrationMock: vi.fn(),
  }),
);

vi.mock("./narrator.js", () => ({
  narratorKind: () => "web-speech",
  narrate: narrateMock,
  narrationGeneration: () => 0,
  estimateNarrationS: () => 35,
  stopNarration: stopNarrationMock,
  primeNarration: primeNarrationMock,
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

interface SilenceHarness {
  /** AudioContext constructions the run attempted (music would need one). */
  audioCreates: string[];
  runFramesUntilSettled: () => string;
  clickRetry: () => void;
  clickQuit: () => void;
  clock: () => string;
  hint: () => string;
  retryVisible: () => boolean;
  cleanup: () => void;
}

function mountGameWithAudioSpy(): SilenceHarness {
  const audioCreates: string[] = [];
  const g = globalThis as unknown as Record<string, unknown>;
  const prevWindow = g.window;
  const prevDocument = g.document;
  const prevRAF = g.requestAnimationFrame;
  const prevCAF = g.cancelAnimationFrame;
  const fakeWindow = {
    addEventListener: () => {},
    removeEventListener: () => {},
    setTimeout: () => 0,
    AudioContext: class {
      constructor() {
        audioCreates.push("AudioContext");
      }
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

  const marker = DEMO_MARKERS[0] as Marker;
  const story: StoryScript = {
    text: "A long time ago in the bayou the torch was lit and the story began.",
    wordCount: 15,
    source: "on_device",
    modelNote: "local fallback",
  };
  const quiz = {
    questions: [
      {
        question: "Q1?",
        options: ["a", "b", "c", "d"],
        correctIndex: 0,
      },
      {
        question: "Q2?",
        options: ["a", "b", "c", "d"],
        correctIndex: 1,
      },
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
  const cleanupGame = mountGame(
    root as unknown as HTMLElement,
    run,
    () => {},
    () => {},
  );

  let now = 1000;
  return {
    audioCreates,
    runFramesUntilSettled: () => {
      for (let i = 0; i < 3000; i++) {
        const cb = rafCbs.shift();
        if (!cb) break;
        now += 100;
        cb(now);
        const hook = (fakeWindow as unknown as { __ptGame?: { state: () => { status: string } } })
          .__ptGame;
        if (hook && hook.state().status !== "running") return hook.state().status;
      }
      const hook = (fakeWindow as unknown as { __ptGame?: { state: () => { status: string } } })
        .__ptGame;
      return hook?.state().status ?? "unknown";
    },
    clickRetry: () => {
      retry.fire("click", {} as never);
    },
    clickQuit: () => {
      quit.fire("click", {} as never);
    },
    clock: () => clock.textContent,
    hint: () => hint.textContent,
    retryVisible: () => (retry.hidden as boolean) === false,
    cleanup: () => {
      cleanupGame();
      g.window = prevWindow;
      g.document = prevDocument;
      g.requestAnimationFrame = prevRAF;
      g.cancelAnimationFrame = prevCAF;
    },
  };
}

const silenceHarnesses: SilenceHarness[] = [];
afterEach(() => {
  while (silenceHarnesses.length > 0) silenceHarnesses.pop()!.cleanup();
  vi.clearAllMocks();
});

function mountedSilence(): SilenceHarness {
  const h = mountGameWithAudioSpy();
  silenceHarnesses.push(h);
  return h;
}

describe("game run without music", () => {
  it("creates no AudioContext across mount, crash, and retry", () => {
    const h = mountedSilence();
    expect(h.runFramesUntilSettled()).toBe("crashed");
    expect(h.audioCreates).toHaveLength(0);

    h.clickRetry();
    expect(h.runFramesUntilSettled()).toBe("crashed");
    expect(h.audioCreates).toHaveLength(0);
  });

  it("still narrates the story on every attempt", () => {
    const h = mountedSilence();
    const marker = DEMO_MARKERS[0] as Marker;
    expect(h.runFramesUntilSettled()).toBe("crashed");
    expect(narrateMock).toHaveBeenCalledTimes(1);
    expect(narrateMock).toHaveBeenCalledWith(
      "A long time ago in the bayou the torch was lit and the story began.",
      marker.id,
    );

    h.clickRetry();
    expect(h.runFramesUntilSettled()).toBe("crashed");
    expect(narrateMock).toHaveBeenCalledTimes(2);
  });

  it("quitting mid-run stops the narration voice", () => {
    const h = mountedSilence();
    // startRun silences any previous voice before narrating the new run.
    expect(stopNarrationMock).toHaveBeenCalledTimes(1);
    h.clickQuit();
    // Quitting runs cleanup, which stops the voice — leaving mid-run
    // never leaves a narration behind.
    expect(stopNarrationMock).toHaveBeenCalledTimes(2);
  });

  it("primes the narration element inside the retry tap", () => {
    const h = mountedSilence();
    const marker = DEMO_MARKERS[0] as Marker;
    expect(h.runFramesUntilSettled()).toBe("crashed");
    // Mounting narrates without priming (no gesture at mount); the retry
    // tap re-blesses the shared element for the new run's narration.
    expect(primeNarrationMock).not.toHaveBeenCalled();
    h.clickRetry();
    expect(primeNarrationMock).toHaveBeenCalledTimes(1);
    expect(primeNarrationMock).toHaveBeenCalledWith(marker.id);
    expect(h.runFramesUntilSettled()).toBe("crashed");
  });

  it("the run itself still advances and crashes honestly", () => {
    const h = mountedSilence();
    expect(h.runFramesUntilSettled()).toBe("crashed");
    // The clock ran (not stuck at zero), the crash path armed the retry.
    expect(h.clock()).not.toBe("0.0s");
    expect(h.clock()).not.toBe("");
    expect(h.retryVisible()).toBe(true);
    expect(h.hint()).toContain("Crashed");
  });
});

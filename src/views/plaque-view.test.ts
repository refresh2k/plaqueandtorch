import { afterEach, describe, expect, it, vi } from "vitest";
import { DEMO_MARKERS } from "../markers.js";
import type { GeneratedQuiz, StoryScript } from "../types.js";
import type { RunPrep } from "./plaque-view.js";

const { writeStoryMock, generateQuizMock, primeMock } = vi.hoisted(() => ({
  writeStoryMock: vi.fn(),
  generateQuizMock: vi.fn(),
  primeMock: vi.fn(),
}));

vi.mock("../narrator.js", () => ({ primeNarration: primeMock }));
vi.mock("../story.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../story.js")>()),
  writeStory: writeStoryMock,
  stripMarkdown: (s: string) => s,
}));
vi.mock("../quiz.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../quiz.js")>()),
  generateQuiz: generateQuizMock,
}));
vi.mock("./plaque-fit.js", () => ({ fitPlaqueText: vi.fn() }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  vi.clearAllMocks();
});

type Listener = () => void;

interface FakeNode {
  listeners: Map<string, Listener[]>;
  addEventListener: (type: string, fn: Listener) => void;
  fire: (type: string) => void;
  [key: string]: unknown;
}

function fakeNode(extra: Record<string, unknown> = {}): FakeNode {
  const listeners = new Map<string, Listener[]>();
  return {
    listeners,
    addEventListener: (type: string, fn: Listener) => {
      listeners.set(type, [...(listeners.get(type) ?? []), fn]);
    },
    fire: (type: string) => {
      for (const fn of [...(listeners.get(type) ?? [])]) fn();
    },
    ...extra,
  };
}

const story: StoryScript = {
  text: "The torch was lit and carried far.",
  wordCount: 7,
  source: "on_device",
  modelNote: "test",
};

const quiz: GeneratedQuiz = {
  questions: [
    {
      question: "What was lit?",
      options: ["The torch", "The plaque", "The map", "The quiz"],
      correctIndex: 0,
    },
    {
      question: "How far?",
      options: ["Near", "Far", "Nowhere", "Back"],
      correctIndex: 1,
    },
  ],
  source: "on_device",
  modelNote: "test",
};

async function mount(opts?: { prepTimeoutMs?: number }): Promise<{
  play: FakeNode;
  plays: RunPrep[];
  markerId: string;
}> {
  vi.stubGlobal("window", {
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  });
  const { mountPlaque } = await import("./plaque-view.js");
  const marker = DEMO_MARKERS[0];
  if (!marker) throw new Error("DEMO_MARKERS empty");
  const text = fakeNode();
  const img = fakeNode({ complete: true, naturalWidth: 10 });
  const frame = fakeNode({ querySelector: (_sel: string) => img });
  const play = fakeNode();
  const back = fakeNode();
  const plays: RunPrep[] = [];
  const root = {
    innerHTML: "",
    querySelector: (sel: string): FakeNode => {
      switch (sel) {
        case ".plaque-text":
          return text;
        case ".plaque-frame":
          return frame;
        case "#plaque-back":
          return back;
        case "#plaque-play":
          return play;
        default:
          throw new Error(`unexpected selector ${sel}`);
      }
    },
  };
  mountPlaque(
    root as unknown as HTMLElement,
    marker,
    (prep) => {
      plays.push(prep);
    },
    () => {},
    opts,
  );
  return { play, plays, markerId: marker.id };
}

describe("plaque play tap (gesture-kept run start)", () => {
  it("starts the run synchronously in the tap when prep already finished", async () => {
    writeStoryMock.mockResolvedValue(story);
    generateQuizMock.mockResolvedValue(quiz);
    const h = await mount();
    // Prep lands while the player reads the plaque.
    await new Promise((r) => setTimeout(r, 10));

    h.play.fire("click");
    // Same stack, no await between: primed AND started — the audible
    // play() keeps the tap's user activation on strict Android Chrome.
    expect(primeMock).toHaveBeenCalledWith(h.markerId);
    expect(h.plays).toHaveLength(1);
    // The settled attempt-0 flight rides into the run for adoption.
    expect(h.plays[0]).toEqual({ story, quiz, quizPromise: expect.any(Promise) });
  });

  it("blesses the element and waits for prep when the tap beats it", async () => {
    let resolveStory!: (s: StoryScript) => void;
    let resolveQuiz!: (q: GeneratedQuiz) => void;
    writeStoryMock.mockReturnValue(
      new Promise<StoryScript>((r) => {
        resolveStory = r;
      }),
    );
    generateQuizMock.mockReturnValue(
      new Promise<GeneratedQuiz>((r) => {
        resolveQuiz = r;
      }),
    );
    const h = await mount();

    h.play.fire("click");
    expect(primeMock).toHaveBeenCalledWith(h.markerId);
    expect(h.plays).toHaveLength(0);
    resolveStory(story);
    resolveQuiz(quiz);
    await new Promise((r) => setTimeout(r, 10));
    expect(h.plays).toHaveLength(1);
    expect(h.plays[0]).toEqual({ story, quiz, quizPromise: expect.any(Promise) });
  });

  it("starts with local fallbacks when prep stalls past the bounded wait", async () => {
    writeStoryMock.mockReturnValue(new Promise(() => {}));
    generateQuizMock.mockReturnValue(new Promise(() => {}));
    const h = await mount({ prepTimeoutMs: 20 });

    const start = Date.now();
    h.play.fire("click");
    expect(primeMock).toHaveBeenCalledWith(h.markerId);
    expect(h.plays).toHaveLength(0);
    await new Promise((r) => setTimeout(r, 60));
    // Bounded, and exactly once — the tap is never a dead end.
    expect(Date.now() - start).toBeLessThan(2000);
    expect(h.plays).toHaveLength(1);
    expect(h.plays[0]!.quiz.questions).toHaveLength(2);
    expect(h.plays[0]!.quiz.modelNote).toBe("local generator");
    expect(h.plays[0]!.story.text.length).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 40));
    expect(h.plays).toHaveLength(1);
  });

  it("still starts the run when prep rejects", async () => {
    writeStoryMock.mockRejectedValue(new Error("story down"));
    generateQuizMock.mockRejectedValue(new Error("quiz down"));
    const h = await mount();

    h.play.fire("click");
    expect(primeMock).toHaveBeenCalledWith(h.markerId);
    await new Promise((r) => setTimeout(r, 10));
    // A rejection falls back instead of swallowing the tap.
    expect(h.plays).toHaveLength(1);
    expect(h.plays[0]!.quiz.questions).toHaveLength(2);
    expect(h.plays[0]!.quiz.modelNote).toBe("local generator");
    expect(h.plays[0]!.story.text.length).toBeGreaterThan(0);
  });

  it("hands the still-flying quiz flight to the run when the tap beats prep", async () => {
    writeStoryMock.mockResolvedValue(story);
    let resolveQuiz!: (q: GeneratedQuiz) => void;
    generateQuizMock.mockReturnValue(
      new Promise<GeneratedQuiz>((r) => {
        resolveQuiz = r;
      }),
    );
    const h = await mount({ prepTimeoutMs: 20 });

    h.play.fire("click");
    expect(h.plays).toHaveLength(0);
    resolveQuiz(quiz);
    await new Promise((r) => setTimeout(r, 10));
    // The run adopts prep's flight instead of starting a second one.
    expect(h.plays).toHaveLength(1);
    expect(h.plays[0]!.quiz).toEqual(quiz);
    await expect(h.plays[0]!.quizPromise).resolves.toEqual(quiz);
  });

  it("leaves the quiz slot empty when prep's quiz generation fails", async () => {
    writeStoryMock.mockResolvedValue(story);
    generateQuizMock.mockRejectedValue(new Error("quiz down"));
    const h = await mount();
    await new Promise((r) => setTimeout(r, 10));

    h.play.fire("click");
    // Local standing quiz, no flight to adopt — the run start kicks off
    // a fresh attempt-0 flight of its own (Run X8).
    expect(h.plays).toHaveLength(1);
    expect(h.plays[0]!.quiz.modelNote).toBe("local generator");
    expect(h.plays[0]!.quizPromise).toBeUndefined();
  });
});

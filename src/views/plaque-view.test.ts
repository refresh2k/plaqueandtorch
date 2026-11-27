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

async function mount(opts?: { quizSalt?: string }): Promise<{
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

describe("plaque play tap (synchronous run start)", () => {
  it("starts the run synchronously in the tap when prep already finished", async () => {
    writeStoryMock.mockResolvedValue(story);
    generateQuizMock.mockResolvedValue(quiz);
    const h = await mount({ quizSalt: "salt-a" });
    // Prep lands while the player reads the plaque.
    await new Promise((r) => setTimeout(r, 10));

    h.play.fire("click");
    // Same stack, no await between: primed AND started — the audible
    // play() keeps the tap's user activation on strict Android Chrome.
    expect(primeMock).toHaveBeenCalledWith(h.markerId);
    expect(h.plays).toHaveLength(1);
    // The settled attempt-0 flight rides into the run for adoption; the
    // settled story is already `story`, so no story flight rides along.
    expect(h.plays[0]).toEqual({
      story,
      quiz,
      quizSalt: "salt-a",
      quizPromise: expect.any(Promise),
    });
    expect(h.plays[0]!.storyPromise).toBeUndefined();
  });

  it("starts at once with fallbacks when the tap beats prep, adopting flights late", async () => {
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
    const h = await mount({ quizSalt: "salt-a" });

    // The tap never awaits the flights: the run starts on this stack
    // with the local fallback story and the salted local quiz.
    h.play.fire("click");
    expect(primeMock).toHaveBeenCalledWith(h.markerId);
    expect(h.plays).toHaveLength(1);
    expect(h.plays[0]!.story.text.length).toBeGreaterThan(0);
    expect(h.plays[0]!.quiz.questions).toHaveLength(2);
    expect(h.plays[0]!.quiz.modelNote).toBe("local generator");
    expect(h.plays[0]!.quizSalt).toBe("salt-a");
    // Both still-flying steps ride into the run for late adoption.
    expect(h.plays[0]!.quizPromise).toBeInstanceOf(Promise);
    expect(h.plays[0]!.storyPromise).toBeInstanceOf(Promise);
    // Their landing starts nothing new — exactly one start per tap.
    resolveStory(story);
    resolveQuiz(quiz);
    await new Promise((r) => setTimeout(r, 10));
    expect(h.plays).toHaveLength(1);
    await expect(h.plays[0]!.quizPromise).resolves.toEqual(quiz);
    await expect(h.plays[0]!.storyPromise).resolves.toEqual(story);
  });

  it("starts the run without awaiting never-resolving story/quiz flights", async () => {
    writeStoryMock.mockReturnValue(new Promise(() => {}));
    generateQuizMock.mockReturnValue(new Promise(() => {}));
    const h = await mount({ quizSalt: "salt-a" });

    // Hung flights hold the tap for zero ms: the start is synchronous,
    // far inside the ~300 ms budget, and exactly once.
    const start = Date.now();
    h.play.fire("click");
    expect(Date.now() - start).toBeLessThan(300);
    expect(primeMock).toHaveBeenCalledWith(h.markerId);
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
    const h = await mount({ quizSalt: "salt-a" });
    await new Promise((r) => setTimeout(r, 10));

    h.play.fire("click");
    expect(primeMock).toHaveBeenCalledWith(h.markerId);
    // A rejection falls back instead of swallowing the tap.
    expect(h.plays).toHaveLength(1);
    expect(h.plays[0]!.quiz.questions).toHaveLength(2);
    expect(h.plays[0]!.quiz.modelNote).toBe("local generator");
    expect(h.plays[0]!.story.text.length).toBeGreaterThan(0);
    // Failed flights leave their slots empty — the run start kicks off
    // a fresh attempt-0 quiz flight of its own (Run X8).
    expect(h.plays[0]!.quizPromise).toBeUndefined();
    expect(h.plays[0]!.storyPromise).toBeUndefined();
  });

  it("mints a fresh salt per entry and salts the attempt-0 flight", async () => {
    writeStoryMock.mockResolvedValue(story);
    generateQuizMock.mockResolvedValue(quiz);
    const first = await mount();
    const second = await mount();

    expect(generateQuizMock).toHaveBeenCalledTimes(2);
    const saltA = generateQuizMock.mock.calls[0]![1] as { salt: string };
    const saltB = generateQuizMock.mock.calls[1]![1] as { salt: string };
    // Every plaque entry — initial play or fresh re-entry — mints a new
    // salt for its attempt-0 flight; no two entries share one.
    expect(generateQuizMock.mock.calls[0]![1]).toEqual({
      attempt: 0,
      salt: saltA.salt,
    });
    expect(saltA.salt).toBeTruthy();
    expect(saltB.salt).toBeTruthy();
    expect(saltB.salt).not.toBe(saltA.salt);
    first.play.fire("click");
    second.play.fire("click");
    expect(first.plays[0]!.quizSalt).toBe(saltA.salt);
    expect(second.plays[0]!.quizSalt).toBe(saltB.salt);
  });

  it("hands the still-flying quiz flight to the run when the tap beats prep", async () => {
    writeStoryMock.mockResolvedValue(story);
    let resolveQuiz!: (q: GeneratedQuiz) => void;
    generateQuizMock.mockReturnValue(
      new Promise<GeneratedQuiz>((r) => {
        resolveQuiz = r;
      }),
    );
    const h = await mount({ quizSalt: "salt-a" });

    h.play.fire("click");
    // Started at once on the fallback quiz; the flight adopts on arrival.
    expect(h.plays).toHaveLength(1);
    expect(h.plays[0]!.quiz.modelNote).toBe("local generator");
    resolveQuiz(quiz);
    await new Promise((r) => setTimeout(r, 10));
    expect(h.plays).toHaveLength(1);
    await expect(h.plays[0]!.quizPromise).resolves.toEqual(quiz);
  });

  it("leaves the quiz slot empty when prep's quiz generation fails", async () => {
    writeStoryMock.mockResolvedValue(story);
    generateQuizMock.mockRejectedValue(new Error("quiz down"));
    const h = await mount({ quizSalt: "salt-a" });
    await new Promise((r) => setTimeout(r, 10));

    h.play.fire("click");
    // Local standing quiz, no flight to adopt — the run start kicks off
    // a fresh attempt-0 flight of its own (Run X8).
    expect(h.plays).toHaveLength(1);
    expect(h.plays[0]!.quiz.modelNote).toBe("local generator");
    expect(h.plays[0]!.quizPromise).toBeUndefined();
  });
});

describe("plaque desktop composition (>=1024px)", () => {
  async function mountResponsive(wide: boolean): Promise<{
    html: () => string;
    classes: string[];
    play: FakeNode;
    plays: RunPrep[];
    markerId: string;
  }> {
    vi.stubGlobal("window", {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      matchMedia: () => ({ matches: wide }),
    });
    const { mountPlaque } = await import("./plaque-view.js");
    const marker = DEMO_MARKERS[0];
    if (!marker) throw new Error("DEMO_MARKERS empty");
    writeStoryMock.mockResolvedValue(story);
    generateQuizMock.mockResolvedValue(quiz);
    const text = fakeNode();
    const img = fakeNode({ complete: true, naturalWidth: 10 });
    const frame = fakeNode({ querySelector: (_sel: string) => img });
    const play = fakeNode();
    const back = fakeNode();
    const plays: RunPrep[] = [];
    const classes: string[] = [];
    let html = "";
    const root = {
      set innerHTML(v: string) {
        html = v;
      },
      get innerHTML(): string {
        return html;
      },
      classList: {
        add: (c: string) => {
          classes.push(c);
        },
        remove: () => {},
      },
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
      { quizSalt: "salt-a" },
    );
    return {
      html: () => html,
      classes,
      play,
      plays,
      markerId: marker.id,
    };
  }

  it("renders the artifact in the stage and reading + actions in the rail", async () => {
    const h = await mountResponsive(true);
    expect(h.classes).toContain("view-dt");
    expect(h.html()).toContain('class="dt-shell dt-plaque"');
    const stageAt = h.html().indexOf('class="dt-stage"');
    const railAt = h.html().indexOf('class="dt-rail"');
    expect(stageAt).toBeGreaterThan(-1);
    expect(railAt).toBeGreaterThan(stageAt);
    // The artifact image sits in the stage…
    const frameAt = h.html().indexOf("plaque-frame");
    expect(frameAt).toBeGreaterThan(stageAt);
    expect(frameAt).toBeLessThan(railAt);
    // …while the rail carries the reading text and both actions.
    expect(h.html().indexOf("plaque-reading")).toBeGreaterThan(railAt);
    expect(h.html().indexOf('id="plaque-play"')).toBeGreaterThan(railAt);
    expect(h.html().indexOf('id="plaque-back"')).toBeGreaterThan(railAt);
    // The run still starts synchronously from the rail action.
    h.play.fire("click");
    expect(primeMock).toHaveBeenCalledWith(h.markerId);
    expect(h.plays).toHaveLength(1);
    // No enlarge hint: the full text already sits in the rail.
    expect(h.html()).not.toContain("Tap the plaque to read it big.");
  });

  it("stays a single column below 1024px", async () => {
    const h = await mountResponsive(false);
    expect(h.classes).not.toContain("view-dt");
    expect(h.html()).toContain("plaque-card");
    expect(h.html()).toContain('id="plaque-play"');
    expect(h.html()).not.toContain("dt-shell");
    // Mobile keeps the hint — the rail text does not exist there.
    expect(h.html()).toContain("Tap the plaque to read it big.");
  });
});

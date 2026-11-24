import { beforeEach, describe, expect, it, vi } from "vitest";
import { generateQuizInCloud } from "./cloud.js";
import { ALL_MARKERS, PLACED_MARKERS } from "./markers.js";
import { askNano } from "./nano.js";
import type { Marker, QuizQuestion } from "./types.js";
import {
  buildQuizLocally,
  generateQuiz,
  gradeQuiz,
  mintQuizSalt,
  parseNanoQuiz,
  quizVariationDirective,
  type LocalQuizOptions,
} from "./quiz.js";

vi.mock("./nano.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./nano.js")>()),
  askNano: vi.fn(),
}));
vi.mock("./cloud.js", () => ({ generateQuizInCloud: vi.fn() }));

const askNanoMock = vi.mocked(askNano);
const cloudMock = vi.mocked(generateQuizInCloud);

beforeEach(() => {
  vi.clearAllMocks();
  // Both AI steps down by default: the cascade lands on the local
  // generator. Individual tests opt steps back up.
  askNanoMock.mockRejectedValue(new Error("Nano absent"));
  cloudMock.mockRejectedValue(new Error("Cloud unconfigured"));
});

const NANO_A = JSON.stringify([
  {
    q: "In what year did the battle occur?",
    options: ["1861", "1862", "1863", "1864"],
    answer: 1,
  },
  {
    q: "Who led the charge up the hill?",
    options: ["Grant", "Lee", "Sherman", "Jackson"],
    answer: 0,
  },
]);

const NANO_B = JSON.stringify([
  {
    q: "Which river runs past the marker site?",
    options: ["Mississippi", "Atchafalaya", "Red", "Sabine"],
    answer: 2,
  },
  {
    q: "What stood on this ground in 1840?",
    options: ["A fort", "A mill", "A depot", "A chapel"],
    answer: 3,
  },
]);

const CLOUD_QUESTIONS: QuizQuestion[] = [
  {
    question: "Cloud question one about this marker?",
    options: ["Alpha one", "Beta one", "Gamma one", "Delta one"],
    correctIndex: 2,
  },
  {
    question: "Cloud question two about this marker?",
    options: ["Alpha two", "Beta two", "Gamma two", "Delta two"],
    correctIndex: 0,
  },
];

describe("quiz", () => {
  it("builds a valid 2-question quiz for EVERY placed marker", () => {
    expect(PLACED_MARKERS.length).toBeGreaterThan(300);
    for (const m of PLACED_MARKERS) {
      const quiz = buildQuizLocally(m);
      expect(quiz.questions).toHaveLength(2);
      expect(quiz.source).toBe("on_device");
      for (const q of quiz.questions) {
        expect(q.question.length).toBeGreaterThan(10);
        expect(q.options).toHaveLength(4);
        expect(new Set(q.options).size).toBe(4);
        expect(q.correctIndex).toBeGreaterThanOrEqual(0);
        expect(q.correctIndex).toBeLessThanOrEqual(3);
        expect(q.options[q.correctIndex]?.length).toBeGreaterThan(0);
      }
    }
  });

  it("covers the two blank-inscription Nebraska seeds without duplicates", async () => {
    const { getMarker } = await import("./markers.js");
    for (const id of ["ne-04", "ne-09"]) {
      const quiz = buildQuizLocally(getMarker(id)!);
      expect(quiz.questions).toHaveLength(2);
      expect(quiz.questions[0]!.question).not.toBe(quiz.questions[1]!.question);
      for (const q of quiz.questions) {
        expect(new Set(q.options).size).toBe(4);
      }
    }
  });

  it("never leaks the correct answer inside the question text", () => {
    for (const m of PLACED_MARKERS) {
      const quiz = buildQuizLocally(m);
      for (const q of quiz.questions) {
        expect(q.question).not.toContain(q.options[q.correctIndex] as string);
      }
    }
  });

  it("blanks repeated facts (la-01 names 1862 twice)", () => {
    const m = PLACED_MARKERS.find((x) => x.id === "la-01")!;
    const quiz = buildQuizLocally(m);
    for (const q of quiz.questions) {
      expect(q.question).not.toContain("1862");
    }
  });

  it("is deterministic per marker", () => {
    const m = ALL_MARKERS[0]!;
    expect(buildQuizLocally(m)).toEqual(buildQuizLocally(m));
  });

  it("passes only when both answers are correct", () => {
    const quiz = buildQuizLocally(ALL_MARKERS[3]!);
    const right = quiz.questions.map((q) => q.correctIndex);
    expect(gradeQuiz(quiz, { picked: right })).toBe(true);
    expect(gradeQuiz(quiz, { picked: [(right[0]! + 1) % 4, right[1]!] })).toBe(false);
    expect(gradeQuiz(quiz, { picked: [right[0]!] })).toBe(false);
  });

  it("parses valid Nano JSON and rejects garbage", () => {
    const raw = `[{"q":"In what year?","options":["1861","1862","1863","1864"],"answer":2},
      {"q":"Who led?","options":["A","B","C","D"],"answer":0}]`;
    const parsed = parseNanoQuiz(raw);
    expect(parsed).not.toBeNull();
    expect(parsed![0].correctIndex).toBe(2);
    expect(parseNanoQuiz("no json here")).toBeNull();
    expect(parseNanoQuiz('[{"q":"short","options":["A"],"answer":9}]')).toBeNull();
  });

  it("generateQuiz falls back locally when Nano is absent (node)", async () => {
    const quiz = await generateQuiz(ALL_MARKERS[10]!);
    expect(quiz.questions).toHaveLength(2);
    expect(quiz.source).toBe("on_device");
  });
});

describe("quiz cascade (Nano → cloud → local)", () => {
  it("serves Nano first and never touches the cloud", async () => {
    askNanoMock.mockResolvedValue(NANO_A);
    const quiz = await generateQuiz(ALL_MARKERS[10]!);
    expect(quiz.source).toBe("on_device");
    expect(quiz.modelNote).toBe("Gemini Nano");
    expect(quiz.questions[0]!.question).toContain("battle");
    expect(quiz.questions[0]!.correctIndex).toBe(1);
    expect(cloudMock).not.toHaveBeenCalled();
  });

  it("tries the cloud second when Nano is absent, honestly labeled", async () => {
    cloudMock.mockResolvedValue(CLOUD_QUESTIONS);
    const quiz = await generateQuiz(ALL_MARKERS[10]!);
    expect(quiz.source).toBe("in_cloud");
    expect(quiz.modelNote).toMatch(/cloud/i);
    expect(quiz.questions).toEqual(CLOUD_QUESTIONS);
    expect(askNanoMock).toHaveBeenCalledTimes(1);
    expect(cloudMock).toHaveBeenCalledTimes(1);
    expect(cloudMock).toHaveBeenCalledWith(ALL_MARKERS[10], {
      attempt: undefined,
      salt: undefined,
    });
    // Nano ran before the cloud step.
    expect(askNanoMock.mock.invocationCallOrder[0]).toBeLessThan(
      cloudMock.mock.invocationCallOrder[0] as number,
    );
  });

  it("tries the cloud when Nano replies unusable JSON", async () => {
    askNanoMock.mockResolvedValue("no json here");
    cloudMock.mockResolvedValue(CLOUD_QUESTIONS);
    const quiz = await generateQuiz(ALL_MARKERS[10]!);
    expect(quiz.source).toBe("in_cloud");
    expect(cloudMock).toHaveBeenCalledTimes(1);
  });

  it("falls through to local when the cloud step fails", async () => {
    cloudMock.mockRejectedValue(new Error("quota project deleted"));
    const quiz = await generateQuiz(ALL_MARKERS[10]!);
    expect(quiz.source).toBe("on_device");
    expect(quiz.modelNote).toBe("local generator");
    expect(quiz.questions).toHaveLength(2);
  });

  it("falls through to local when the cloud reply is unusable", async () => {
    cloudMock.mockResolvedValue([CLOUD_QUESTIONS[0]!]);
    const quiz = await generateQuiz(ALL_MARKERS[10]!);
    expect(quiz.source).toBe("on_device");
    expect(quiz.modelNote).toBe("local generator");
    expect(quiz.questions).toHaveLength(2);
  });

  it("never waits on the cloud past its timeout", async () => {
    cloudMock.mockReturnValue(new Promise(() => {}));
    const start = Date.now();
    const quiz = await generateQuiz(ALL_MARKERS[10]!, { cloudTimeoutMs: 15 });
    expect(Date.now() - start).toBeLessThan(2000);
    expect(quiz.source).toBe("on_device");
    expect(quiz.modelNote).toBe("local generator");
  });

  it("moves past a Nano step that never resolves (unready desktop Nano)", async () => {
    // Desktop Chrome can expose Nano as present-but-unready — a session
    // promise pended on a model download. The cascade must not wait.
    askNanoMock.mockReturnValue(new Promise(() => {}));
    cloudMock.mockResolvedValue(CLOUD_QUESTIONS);
    const start = Date.now();
    const quiz = await generateQuiz(ALL_MARKERS[10]!, { nanoTimeoutMs: 15 });
    expect(Date.now() - start).toBeLessThan(2000);
    expect(quiz.source).toBe("in_cloud");
    expect(quiz.questions).toEqual(CLOUD_QUESTIONS);
    expect(cloudMock).toHaveBeenCalledTimes(1);
  });
});

describe("fresh quiz every attempt", () => {
  it("two consecutive local attempts never receive the identical quiz", () => {
    for (const m of PLACED_MARKERS) {
      const first = buildQuizLocally(m, { attempt: 0 });
      const second = buildQuizLocally(m, { attempt: 1 });
      expect(second).not.toEqual(first);
    }
  });

  it("run-back salts vary the quiz within one attempt", () => {
    for (const m of PLACED_MARKERS) {
      const first = buildQuizLocally(m, { attempt: 2, salt: "runback-1" });
      const second = buildQuizLocally(m, { attempt: 2, salt: "runback-2" });
      expect(second).not.toEqual(first);
    }
  });

  it("the same attempt seed stays deterministic", () => {
    const m = ALL_MARKERS[0]!;
    expect(buildQuizLocally(m, { attempt: 1 })).toEqual(
      buildQuizLocally(m, { attempt: 1 }),
    );
  });

  it("seeded quizzes stay valid for EVERY placed marker", () => {
    for (const m of PLACED_MARKERS) {
      const quiz = buildQuizLocally(m, { attempt: 3, salt: "runback-1" });
      expect(quiz.questions).toHaveLength(2);
      expect(quiz.source).toBe("on_device");
      for (const q of quiz.questions) {
        expect(q.question.length).toBeGreaterThan(10);
        expect(q.options).toHaveLength(4);
        expect(new Set(q.options).size).toBe(4);
        expect(q.correctIndex).toBeGreaterThanOrEqual(0);
        expect(q.correctIndex).toBeLessThanOrEqual(3);
        // Grounded and honest: the answer is never in the question.
        expect(q.question).not.toContain(q.options[q.correctIndex] as string);
      }
    }
  });

  it("generateQuiz calls the generator anew per attempt (varying Nano)", async () => {
    askNanoMock.mockResolvedValueOnce(NANO_A).mockResolvedValueOnce(NANO_B);
    const first = await generateQuiz(ALL_MARKERS[10]!, { attempt: 0 });
    const second = await generateQuiz(ALL_MARKERS[10]!, { attempt: 1 });
    expect(askNanoMock).toHaveBeenCalledTimes(2);
    expect(second).not.toEqual(first);
  });

  it("generateQuiz local fallback varies by attempt when AI steps fail", async () => {
    const first = await generateQuiz(ALL_MARKERS[10]!, { attempt: 0 });
    const second = await generateQuiz(ALL_MARKERS[10]!, { attempt: 1 });
    expect(first.source).toBe("on_device");
    expect(second.source).toBe("on_device");
    expect(second).not.toEqual(first);
  });
});

describe("per-start salt variation (every tier)", () => {
  it("two run starts with different salts produce different local quizzes", () => {
    for (const m of PLACED_MARKERS) {
      const first = buildQuizLocally(m, { attempt: 0, salt: "salt-a" });
      const second = buildQuizLocally(m, { attempt: 0, salt: "salt-b" });
      expect(second).not.toEqual(first);
    }
  });

  it("mintQuizSalt mints a fresh nonce per run start", () => {
    const salts = new Set<string>();
    for (let i = 0; i < 100; i++) salts.add(mintQuizSalt());
    expect(salts.size).toBe(100);
  });

  it("the variation directive carries the salt, and stays empty unseeded", () => {
    const directive = quizVariationDirective({ attempt: 1, salt: "salt-b" });
    expect(directive).toContain("salt-b");
    expect(directive).toContain("DIFFERENT");
    expect(quizVariationDirective({})).toBe("");
  });

  it("the Nano prompt carries the run start's salt", async () => {
    askNanoMock.mockResolvedValue(NANO_A);
    await generateQuiz(ALL_MARKERS[10]!, { attempt: 0, salt: "salt-a" });
    const prompt = askNanoMock.mock.calls[0]![0] as string;
    expect(prompt).toContain("salt-a");
    expect(prompt).toContain("DIFFERENT");
  });

  it("the unseeded Nano prompt stays historical (no directive)", async () => {
    askNanoMock.mockResolvedValue(NANO_A);
    await generateQuiz(ALL_MARKERS[10]!);
    const prompt = askNanoMock.mock.calls[0]![0] as string;
    expect(prompt).not.toContain("variation");
  });

  it("generateQuiz forwards the attempt and salt to the cloud step", async () => {
    cloudMock.mockResolvedValue(CLOUD_QUESTIONS);
    await generateQuiz(ALL_MARKERS[10]!, { attempt: 1, salt: "salt-b" });
    expect(cloudMock).toHaveBeenCalledWith(ALL_MARKERS[10], {
      attempt: 1,
      salt: "salt-b",
    });
  });

  it("player's repro: with an echoing cloud, the retry asks differently and differs", async () => {
    // Fake cloud step that echoes what it was asked: the returned
    // questions embed the attempt + salt the cascade passed down.
    cloudMock.mockImplementation(
      async (
        _marker: Marker,
        opts?: LocalQuizOptions,
      ): Promise<QuizQuestion[]> => {
        const tag = `${opts?.attempt}:${opts?.salt}`;
        return [
          {
            question: `Cloud echo ${tag} one: which fact stands out?`,
            options: ["echo-a1", "echo-b1", "echo-c1", "echo-d1"],
            correctIndex: 0,
          },
          {
            question: `Cloud echo ${tag} two: which fact stands out?`,
            options: ["echo-a2", "echo-b2", "echo-c2", "echo-d2"],
            correctIndex: 1,
          },
        ];
      },
    );
    const marker = ALL_MARKERS[10]!;
    const first = await generateQuiz(marker, { attempt: 0, salt: "salt-a" });
    // Failed-quiz retry: advanced attempt, freshly minted salt.
    const retry = await generateQuiz(marker, { attempt: 1, salt: "salt-b" });
    // The cloud step was asked DIFFERENTLY per attempt — the salt and
    // variation reach the prompt, not just the local seed.
    expect(cloudMock).toHaveBeenNthCalledWith(1, marker, {
      attempt: 0,
      salt: "salt-a",
    });
    expect(cloudMock).toHaveBeenNthCalledWith(2, marker, {
      attempt: 1,
      salt: "salt-b",
    });
    expect(first.source).toBe("in_cloud");
    expect(retry.source).toBe("in_cloud");
    expect(retry.questions[0]!.question).toContain("1:salt-b");
    expect(retry).not.toEqual(first);
  });
});

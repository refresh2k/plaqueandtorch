import { describe, expect, it } from "vitest";
import { ALL_MARKERS, PLACED_MARKERS } from "./markers.js";
import {
  buildQuizLocally,
  generateQuiz,
  gradeQuiz,
  parseNanoQuiz,
} from "./quiz.js";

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

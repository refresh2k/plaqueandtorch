import { describe, expect, it, vi } from "vitest";
import { DEMO_MARKERS } from "../markers.js";
import type { GeneratedQuiz, Marker, StoryScript } from "../types.js";
import { buildQuizLocally } from "../quiz.js";
import { buildRetryRun, type RunContext } from "./game-view.js";

function runContext(): RunContext {
  const marker = DEMO_MARKERS[0] as Marker;
  const story: StoryScript = {
    text: "A long time ago in the bayou the torch was lit.",
    wordCount: 11,
    source: "on_device",
    modelNote: "local fallback",
  };
  return {
    marker,
    story,
    quiz: buildQuizLocally(marker, { attempt: 0, salt: "salt-a" }),
    attempt: 0,
    quizSalt: "salt-a",
  };
}

describe("buildRetryRun (fresh quiz on retry)", () => {
  it("calls the generator anew with the advanced attempt and a fresh salt", async () => {
    const run = runContext();
    const fresh: GeneratedQuiz = buildQuizLocally(run.marker, {
      attempt: 1,
      salt: "salt-b",
    });
    const generate = vi.fn(async () => fresh);
    const retry = buildRetryRun(run, generate, "salt-b");

    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate).toHaveBeenCalledWith(run.marker, {
      attempt: 1,
      salt: "salt-b",
    });
    expect(retry.attempt).toBe(1);
    expect(retry.quizSalt).toBe("salt-b");
    // The standing quiz is the fresh salted local stand-in — never the
    // failed attempt's quiz object. The fresh promise is what the run
    // adopts while playing.
    expect(retry.quiz).toEqual(
      buildQuizLocally(run.marker, { attempt: 1, salt: "salt-b" }),
    );
    expect(retry.quiz).not.toBe(run.quiz);
    expect(retry.quiz).not.toEqual(run.quiz);
    expect(retry.marker).toBe(run.marker);
    expect(retry.story).toBe(run.story);
    await expect(retry.quizPromise).resolves.toBe(fresh);
  });

  it("mints a fresh salt per retry when none is passed", () => {
    const run = runContext();
    const generate = vi.fn(async (m: Marker) => buildQuizLocally(m));
    const first = buildRetryRun(run, generate);
    const second = buildRetryRun(run, generate);
    // Two separate retries of the same run never share a salt.
    expect(first.quizSalt).not.toBe(run.quizSalt);
    expect(second.quizSalt).not.toBe(run.quizSalt);
    expect(second.quizSalt).not.toBe(first.quizSalt);
    expect(generate).toHaveBeenNthCalledWith(1, run.marker, {
      attempt: 1,
      salt: first.quizSalt,
    });
    expect(generate).toHaveBeenNthCalledWith(2, run.marker, {
      attempt: 1,
      salt: second.quizSalt,
    });
  });

  it("regenerates instead of reusing: the retry quiz differs", async () => {
    const run = runContext();
    const retry = buildRetryRun(
      run,
      async (marker, opts) => buildQuizLocally(marker, opts),
      "salt-b",
    );
    const fresh = await retry.quizPromise;
    expect(fresh).not.toEqual(run.quiz);
  });

  it("keeps advancing the attempt on repeated retries", () => {
    const run = runContext();
    const generate = vi.fn(async (m: Marker) => buildQuizLocally(m));
    const first = buildRetryRun(run, generate, "salt-b");
    const second = buildRetryRun(first, generate, "salt-c");
    expect(first.attempt).toBe(1);
    expect(second.attempt).toBe(2);
    expect(generate).toHaveBeenNthCalledWith(1, run.marker, {
      attempt: 1,
      salt: "salt-b",
    });
    expect(generate).toHaveBeenNthCalledWith(2, run.marker, {
      attempt: 2,
      salt: "salt-c",
    });
  });
});

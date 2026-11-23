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
  return { marker, story, quiz: buildQuizLocally(marker, { attempt: 0 }), attempt: 0 };
}

describe("buildRetryRun (fresh quiz on retry)", () => {
  it("calls the generator anew with the advanced attempt", async () => {
    const run = runContext();
    const fresh: GeneratedQuiz = buildQuizLocally(run.marker, { attempt: 1 });
    const generate = vi.fn(async () => fresh);
    const retry = buildRetryRun(run, generate);

    expect(generate).toHaveBeenCalledTimes(1);
    expect(generate).toHaveBeenCalledWith(run.marker, { attempt: 1 });
    expect(retry.attempt).toBe(1);
    // The standing quiz carries over only as the placeholder — the fresh
    // promise is what the run adopts while playing.
    expect(retry.quiz).toBe(run.quiz);
    expect(retry.marker).toBe(run.marker);
    expect(retry.story).toBe(run.story);
    await expect(retry.quizPromise).resolves.toBe(fresh);
  });

  it("regenerates instead of reusing: the retry quiz differs", async () => {
    const run = runContext();
    const retry = buildRetryRun(run, async (marker, opts) =>
      buildQuizLocally(marker, opts),
    );
    const fresh = await retry.quizPromise;
    expect(fresh).not.toEqual(run.quiz);
  });

  it("keeps advancing the attempt on repeated retries", () => {
    const run = runContext();
    const generate = vi.fn(async (m: Marker) => buildQuizLocally(m));
    const first = buildRetryRun(run, generate);
    const second = buildRetryRun(first, generate);
    expect(first.attempt).toBe(1);
    expect(second.attempt).toBe(2);
    expect(generate).toHaveBeenNthCalledWith(1, run.marker, { attempt: 1 });
    expect(generate).toHaveBeenNthCalledWith(2, run.marker, { attempt: 2 });
  });
});

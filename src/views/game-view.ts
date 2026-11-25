/**
 * Mini-game view: the parameterized runner core, era-skinned, with TTS
 * narration playing alone — no music. The run lasts as long as the
 * story; collecting 85% of the run's stars by story end reaches the
 * quiz, crashing (or falling short) restarts the whole run.
 * Tap anywhere (or Space) to jump — the whole screen is the button.
 */
import { NARRATION_END_TAIL_S, STAR_PASS_RATE } from "../game-config.js";
import {
  enterRunFocus,
  releaseRunFocusThenScroll,
  type RunFocus,
} from "../run-focus.js";
import {
  countPresentedStars,
  createRun,
  evaluateStoryEnd,
  jump,
  passesStarThreshold,
  preloadRunnerSprite,
  renderRun,
  stepRun,
  WORLD_H,
  WORLD_W,
  type RunState,
} from "../engine.js";
import { hashString } from "../geo.js";
import {
  buildQuizLocally,
  generateQuiz,
  mintQuizSalt,
  takeAttemptQuiz,
  type GenerateQuizOptions,
  type LocalQuizOptions,
} from "../quiz.js";
import {
  estimateNarrationS,
  narrate,
  narrationGeneration,
  narratorKind,
  primeNarration,
  stopNarration,
} from "../narrator.js";
import { ERA_LABELS } from "../era.js";
import type { GeneratedQuiz, Marker, StoryScript } from "../types.js";
import { badgeHtml } from "../badges.js";
import { escapeHtml } from "./common.js";
import { isDesktopViewport } from "./desktop.js";

export interface RunContext {
  marker: Marker;
  story: StoryScript;
  quiz: GeneratedQuiz;
  attempt: number;
  /**
   * This run start's quiz salt: minted on plaque entry for attempt 0,
   * freshly minted by buildRetryRun after a failed quiz. The attempt's
   * flight and every local stand-in/fallback share it, so no start ever
   * serves another start's quiz.
   */
  quizSalt: string;
  /**
   * This attempt's background quiz generation: plaque prep's flight for
   * attempt 0 (in flight or ready), buildRetryRun's fresh flight after a
   * failed quiz. Adopted while the run plays; `quiz` stands in until it
   * lands. Absent only when prep's generation failed outright — the run
   * start then kicks off a fresh flight of its own (Run X8).
   */
  quizPromise?: Promise<GeneratedQuiz>;
  /**
   * The run's background story generation, still in flight when the tap
   * beat prep. Adopted on arrival: the display and future narrations
   * take the real story, while sizing stays locked to the start story.
   * Absent when the story already settled before the tap.
   */
  storyPromise?: Promise<StoryScript>;
}

export interface GameViewOptions {
  /** Override the story-end quiz wait (tests). Defaults to 8 s. */
  quizTimeoutMs?: number;
  /** Override the run-back salt mint (tests). Defaults to mintQuizSalt. */
  mintSalt?: () => string;
}

/**
 * Read-only end-of-run snapshot for the desktop quiz stage: the score the
 * run finished with. Display only — scoring itself is untouched.
 */
export interface RunRecap {
  collected: number;
  total: number;
  passPct: number;
  timeS: number;
  attempt: number;
}

export interface GameDesktopInput {
  marker: Marker;
  story: StoryScript;
  passPct: number;
  engineLabel: string;
}

/**
 * Desktop (≥1024px) run composition: the runner canvas renders inside the
 * stage frame (same position and size as the map stage) while the rail
 * carries the head, the live run status, the full story text, and the run
 * buttons full-height. Same control ids as mobile, so the run loop,
 * narration, and HUD wiring serve both unchanged.
 */
export function gameDesktopHtml(g: GameDesktopInput): string {
  return `<div class="dt-shell dt-game game-panel" id="game-panel" tabindex="-1">
    <div class="dt-stage">
      <div class="game-wrap"><canvas id="game-canvas" width="${WORLD_W}" height="${WORLD_H}"></canvas></div>
    </div>
    <aside class="dt-rail">
      <div class="rail-head">
        <h2>${escapeHtml(g.marker.title)}</h2>
        <p class="progress-line" id="game-sub"></p>
        <p class="progress-line">Narration: <span id="game-story">${badgeHtml(g.story.source, g.story.modelNote)}</span> ·
          engine: ${g.engineLabel}</p>
      </div>
      <div class="rail-fill">
        <div class="run-status game-hud">
          <span id="game-clock">0.0s</span>
          <span id="game-stars">★ 0/0</span>
          <span id="game-hint">Tap anywhere / Space to jump</span>
        </div>
        <p class="narration-line" id="narr-line"></p>
        <div class="run-story"><p id="run-story-text">${escapeHtml(g.story.text)}</p></div>
      </div>
      <div class="btn-row rail-actions">
        <button class="btn btn--ghost" id="game-quit">Abandon run</button>
        <button class="btn" id="game-retry" hidden>Run it back</button>
      </div>
    </aside>
  </div>`;
}

export type QuizGenerator = (
  marker: Marker,
  opts: GenerateQuizOptions,
) => Promise<GeneratedQuiz>;

/**
 * Retry context after a failed quiz: the attempt counter advances, a
 * FRESH salt is minted, and a FRESH quiz generates — the retry never
 * reuses the failed run's quiz, so memorizing the first try's answers
 * cannot pass the second. The standing `quiz` is the fresh salted local
 * stand-in (never the failed attempt's quiz object) and the promise
 * kicks off now, salted for this start; callers mount synchronously
 * (narration keeps the tap's user activation) and the run adopts the
 * flight while playing. `generate` and `quizSalt` are injectable for
 * tests.
 */
export function buildRetryRun(
  run: RunContext,
  generate: QuizGenerator = generateQuiz,
  quizSalt: string = mintQuizSalt(),
): RunContext {
  const attempt = run.attempt + 1;
  return {
    ...run,
    attempt,
    quizSalt,
    quiz: buildQuizLocally(run.marker, { attempt, salt: quizSalt }),
    quizPromise: generate(run.marker, { attempt, salt: quizSalt }),
  };
}

export function mountGame(
  root: HTMLElement,
  run: RunContext,
  onSurvived: (quiz: GeneratedQuiz, recap: RunRecap) => void,
  onQuit: () => void,
  opts: GameViewOptions = {},
): () => void {
  const seed = hashString(`run:${run.marker.id}:${run.attempt}`);
  // Start loading the torch-runner sprite now, well before the run starts.
  // The run never waits on it: frames fall back to the primitive figure
  // until the image is ready (or if it fails).
  const sprite = preloadRunnerSprite();
  const passPct = Math.round(STAR_PASS_RATE * 100);
  // The track is sized to the story up front — the file's real
  // duration plus a tail when the marker has one, the word-based
  // estimate otherwise; the live narration sets the finish line.
  // Silent runs (no voice at all) have no finish line to hear, so
  // they run out their sized span instead.
  const storyS = estimateNarrationS(run.story.text, run.marker.id);
  let state: RunState = createRun(seed, storyS);
  let raf = 0;
  let last = 0;
  let silentRun = false;
  let cleaned = false;
  // End-of-narration tail: when the voice stops, the score snapshots and
  // the run plays on NARRATION_END_TAIL_S before the quiz — transition
  // grace, never a second exam. A pass at narration end stays a pass:
  // stars presented during the tail never join the total, and a crash
  // during the tail plays through instead of failing the run.
  let tailEndsAt: number | null = null;
  let tailPassed = false;
  let tailCollected = 0;
  let tailTotal = 0;
  // Fresh quiz per attempt: the plaque prepped this run's quiz, and every
  // retry regenerates in the background while the run plays — a retried
  // run never quizzes the questions the player just saw. `attemptQuiz`
  // is what the quiz screen will show; `quizPending` is the fresher one
  // still generating (adopted on arrival, even mid-run). A failed flight
  // installs a FRESH local quiz for this attempt at once — never the
  // previous attempt's questions.
  let attemptQuiz = run.quiz;
  let quizPending: Promise<GeneratedQuiz> | null = null;
  let quizFallback: LocalQuizOptions = {
    attempt: run.attempt,
    salt: run.quizSalt,
  };
  let quizEpoch = 0;
  const refreshQuiz = (
    pending: Promise<GeneratedQuiz>,
    fallback: LocalQuizOptions,
  ): void => {
    const epoch = ++quizEpoch;
    quizPending = pending;
    quizFallback = fallback;
    void pending.then(
      (fresh) => {
        if (!cleaned && epoch === quizEpoch) {
          attemptQuiz = fresh;
          quizPending = null;
        }
      },
      () => {
        if (!cleaned && epoch === quizEpoch) {
          attemptQuiz = buildQuizLocally(run.marker, fallback);
          quizPending = null;
        }
      },
    );
  };
  if (run.quizPromise) {
    refreshQuiz(run.quizPromise, { attempt: run.attempt, salt: run.quizSalt });
  } else {
    // No flight for this attempt (prep's generation failed outright):
    // kick off a fresh one now, fire-and-forget — the run never waits
    // on it. Adopted while playing; bounded at story end. Salted with
    // this start's salt, matching the prep stand-in it replaces.
    refreshQuiz(
      generateQuiz(run.marker, { attempt: run.attempt, salt: run.quizSalt }),
      { attempt: run.attempt, salt: run.quizSalt },
    );
  }

  const engineKind = narratorKind(run.marker.id);
  const engineLabel =
    engineKind === "narration-file"
      ? "Storyteller voice"
      : engineKind === "web-speech"
        ? "Web Speech"
        : "silent";

  // Desktop (≥1024px): the runner renders inside the stage frame,
  // replacing the map in place — the rail carries status and story.
  // Mobile markup below is untouched.
  const desktop = isDesktopViewport();
  if (desktop) {
    root.classList.add("view-dt");
    root.innerHTML = gameDesktopHtml({
      marker: run.marker,
      story: run.story,
      passPct,
      engineLabel,
    });
  } else {
  root.innerHTML = `<div class="panel game-panel" id="game-panel" tabindex="-1">
    <h2>${escapeHtml(run.marker.title)}</h2>
    <p class="progress-line" id="game-sub"></p>
    <p class="progress-line">Narration: <span id="game-story">${badgeHtml(run.story.source, run.story.modelNote)}</span> ·
      engine: ${engineLabel}</p>
    <div class="game-hud">
      <span id="game-clock">0.0s</span>
      <span id="game-stars">★ 0/0</span>
      <span id="game-hint">Tap anywhere / Space to jump</span>
    </div>
    <div class="game-wrap"><canvas id="game-canvas" width="${WORLD_W}" height="${WORLD_H}"></canvas></div>
    <p class="narration-line" id="narr-line"></p>
    <div class="btn-row">
      <button class="btn btn--ghost" id="game-quit">Abandon run</button>
      <button class="btn" id="game-retry" hidden>Run it back</button>
    </div>
  </div>`;
  }

  const panel = root.querySelector("#game-panel") as HTMLElement;
  const canvas = root.querySelector("#game-canvas") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const clock = root.querySelector("#game-clock") as HTMLElement;
  const starsEl = root.querySelector("#game-stars") as HTMLElement;
  const hint = root.querySelector("#game-hint") as HTMLElement;
  const sub = root.querySelector("#game-sub") as HTMLElement;
  const narrLine = root.querySelector("#narr-line") as HTMLElement;
  const storyBadge = root.querySelector("#game-story") as HTMLElement;
  const retryBtn = root.querySelector("#game-retry") as HTMLButtonElement;
  // Desktop only: the rail's full story text (absent on mobile).
  const storyFull = root.querySelector("#run-story-text") as HTMLElement | null;

  const JUMP_HINT = "Tap anywhere / Space to jump";
  let runBacks = 0;
  const updateSub = (): void => {
    sub.textContent =
      `${ERA_LABELS[run.marker.era]} · collect ${passPct}% of the stars ` +
      `before the story ends · attempt ${run.attempt + 1}${runBacks > 0 ? ` · retry ${runBacks}` : ""}`;
  };
  updateSub();

  const quoteFor = (text: string): string =>
    `“${text.slice(0, 160)}${text.length > 160 ? "…" : ""}”`;
  let storyQuote = quoteFor(run.story.text);
  narrLine.textContent = storyQuote;

  // Late story adoption: the tap starts the run with the fallback story
  // and the real flight lands here. SIZING LOCKS AT START — the track,
  // obstacles, and stars were laid out from the start story's span, and
  // re-sizing mid-run would teleport them — so the adoption only swaps
  // what is safe mid-run: the run's story for future narrations (a
  // retry re-narrates the real story), the displayed quote, and the
  // source badge. The in-flight voice is never swapped, and a fail
  // message (retry showing) is never clobbered. For narration-file
  // markers the voice is the file either way, so nothing audible
  // changes; sizing there comes from the manifest duration, not the
  // text, so fallback and real size identically.
  if (run.storyPromise) {
    void run.storyPromise.then(
      (fresh) => {
        if (cleaned) return;
        run.story = fresh;
        storyQuote = quoteFor(fresh.text);
        storyBadge.innerHTML = badgeHtml(fresh.source, fresh.modelNote);
        if (storyFull) storyFull.textContent = fresh.text;
        if (retryBtn.hidden) narrLine.textContent = storyQuote;
      },
      () => {
        // The start story stands — the run already plays with it.
      },
    );
  }

  // Playtest instrumentation (dev server only; absent from prod builds).
  if (import.meta.env.DEV) {
    (window as unknown as { __ptGame?: unknown }).__ptGame = {
      state: () => state,
      jump: () => jump(state),
    };
  }

  // Run focus: fullscreen when granted, scroll-and-focus fallback
  // otherwise. The epoch guards the async handoff: a focus grant that
  // lands after cleanup (or after a newer engage) is released at once.
  let focus: RunFocus | null = null;
  let focusEpoch = 0;

  const releaseFocus = (): void => {
    focusEpoch++;
    focus?.release();
    focus = null;
  };

  const engageFocus = (): void => {
    const epoch = ++focusEpoch;
    focus?.release();
    focus = null;
    // Desktop holds the stage frame instead of fullscreening out of it;
    // mobile keeps the fullscreen grant path.
    void enterRunFocus(panel, document, { allowFullscreen: !desktop }).then((f) => {
      if (epoch !== focusEpoch || cleaned) {
        f.release();
        return;
      }
      focus = f;
    });
  };

  const cleanup = (): void => {
    if (cleaned) return;
    cleaned = true;
    releaseFocus();
    cancelAnimationFrame(raf);
    stopNarration();
    window.removeEventListener("keydown", onKey);
    root.removeEventListener("pointerdown", onTap);
  };

  const updateHud = (): void => {
    clock.textContent = `${state.t.toFixed(1)}s / ~${Math.round(state.targetS)}s`;
    starsEl.textContent =
      `★ ${state.starsCollected}/${state.stars.length} · ${passPct}% to pass`;
  };

  /** The attempt is over and failed: arm the run-it-back path. */
  const failRun = (hintText: string, narrText: string): void => {
    cancelAnimationFrame(raf);
    stopNarration();
    retryBtn.hidden = false;
    hint.textContent = hintText;
    narrLine.textContent = narrText;
    // The attempt is over: drop fullscreen/the scroll lock first, then
    // bring the retry row on screen once the release has actually
    // settled — a synchronous scroll runs against fullscreen layout and
    // the browser then restores the pre-run (panel-top) position over
    // it. Retry re-engages focus as a gesture.
    const held = focus;
    releaseFocus();
    const epoch = focusEpoch;
    releaseRunFocusThenScroll(held, document, retryBtn, {
      isCancelled: () => cleaned || epoch !== focusEpoch,
    });
  };

  /**
   * Score the run at story end (or the 75 s backstop, only when the
   * narration never finishes): the quiz on a pass, the run-it-back
   * path on a shortfall. A crash owns its own ending — this only
   * scores running/survived runs. A tailed finish scores from the
   * narration-end snapshot; untailed finishes (backstop, silent span)
   * score live, as before.
   */
  const finishRun = (): void => {
    if (cleaned) return;
    if (state.status !== "running" && state.status !== "survived") return;
    cancelAnimationFrame(raf);
    const tailed = tailEndsAt !== null;
    const passed = tailed ? tailPassed : evaluateStoryEnd(state);
    const collected = tailed ? tailCollected : state.starsCollected;
    const total = tailed ? tailTotal : state.stars.length;
    updateHud();
    if (tailed) {
      starsEl.textContent =
        `★ ${collected}/${total} · ${passPct}% to pass`;
    }
    if (passed) {
      // The attempt's quiz is usually adopted long before the finish;
      // only a tap that beats generation holds the quiz screen briefly —
      // bounded, then the fresh local quiz. The quiz screen only reads
      // this attempt's slot: it never starts a new generation of its own.
      // The recap snapshots the finished score for the desktop quiz stage.
      const recap: RunRecap = {
        collected,
        total,
        passPct,
        timeS: state.t,
        attempt: run.attempt,
      };
      if (quizPending) {
        hint.textContent = "Preparing fresh questions…";
        void takeAttemptQuiz(run.marker, attemptQuiz, quizPending, {
          ...quizFallback,
          quizTimeoutMs: opts.quizTimeoutMs,
        }).then(
          (fresh) => {
            if (cleaned) return;
            cleanup();
            onSurvived(fresh, recap);
          },
          () => {
            if (cleaned) return;
            cleanup();
            onSurvived(attemptQuiz, recap);
          },
        );
        return;
      }
      cleanup();
      onSurvived(attemptQuiz, recap);
      return;
    }
    state.status = "failed";
    renderRun(ctx, state, run.marker.era, WORLD_W, WORLD_H, sprite);
    failRun(
      "Short of stars — run it back ↓",
      `Collected ${collected}/${total} — ` +
        `need ${passPct}%. Run it back — the story replays in full.`,
    );
  };

  /**
   * The narration ended: snapshot the score NOW and play on for the tail
   * before the quiz. The snapshot is the whole guardrail — the extra
   * second of play can neither grow the star total nor fail the run.
   */
  const beginEndTail = (): void => {
    if (cleaned) return;
    if (state.status !== "running" && state.status !== "survived") return;
    tailTotal = countPresentedStars(state);
    tailCollected = state.starsCollected;
    tailPassed = passesStarThreshold(tailCollected, tailTotal);
    tailEndsAt = state.t + NARRATION_END_TAIL_S;
  };

  const startRun = (): void => {
    // Silence any in-flight or playing narration first: a restart must
    // produce exactly one voice, never the dead run's plus the new one.
    // The stop also bumps the narration generation, so the dead run's
    // promise resolving late can never end this run (see below).
    stopNarration();
    // First, while the run-start gesture is still fresh for the API.
    engageFocus();
    // Fresh seed every retry: the whole run replays, never the same lap.
    state = createRun(seed + runBacks * 7919, storyS);
    tailEndsAt = null;
    tailPassed = false;
    tailCollected = 0;
    tailTotal = 0;
    retryBtn.hidden = true;
    hint.textContent = JUMP_HINT;
    narrLine.textContent = storyQuote;
    updateSub();
    silentRun = narratorKind(run.marker.id) === "silent";
    const gen = narrationGeneration();
    void narrate(run.story.text, run.marker.id).then(() => {
      // The run's finish line — but only for the narration this run
      // started: a stale resolve (gen moved on) belongs to a dead run.
      // Silent runs resolve at once and time out on their span instead.
      // Voiced runs don't finish here anymore: the voice stopping starts
      // the tail, and the tail ending finishes the run (see frame).
      if (gen !== narrationGeneration() || cleaned || silentRun) return;
      beginEndTail();
    });
    last = performance.now();
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(frame);
  };

  const frame = (now: number): void => {
    if (cleaned) return;
    const dt = (now - last) / 1000;
    last = now;
    stepRun(state, dt);
    if (tailEndsAt !== null && state.status === "crashed") {
      // Tail grace: the narration-end snapshot owns the result, so a
      // crash in the extra second plays through instead of failing it.
      state.status = "running";
    }
    renderRun(ctx, state, run.marker.era, WORLD_W, WORLD_H, sprite);
    updateHud();
    if (state.status === "running") {
      // The narration ended one tail ago: the quiz appears now.
      if (tailEndsAt !== null && state.t >= tailEndsAt) {
        finishRun();
        return;
      }
      // Silent runs have no narration promise to end on: the sized
      // span is the finish line.
      if (silentRun && state.t >= state.targetS) {
        finishRun();
        return;
      }
      raf = requestAnimationFrame(frame);
    } else if (state.status === "survived") {
      // Backstop hit while the story rambles on: score it now.
      finishRun();
    } else if (state.status === "crashed") {
      failRun(
        "Crashed — run it back ↓",
        "The torch dropped. Run it back — the story replays in full.",
      );
    }
    // "failed" is set by finishRun itself, which fails the run already.
  };

  const onKey = (e: KeyboardEvent): void => {
    if (e.code === "Space" || e.code === "ArrowUp") {
      e.preventDefault();
      jump(state);
    }
  };

  // The whole screen is the jump button — big tap target for a phone thumb.
  // Buttons still work: they fire on click, after this pointerdown no-op.
  const onTap = (e: PointerEvent): void => {
    if ((e.target as HTMLElement).closest("button")) return;
    jump(state);
  };

  root.addEventListener("pointerdown", onTap);
  window.addEventListener("keydown", onKey);
  retryBtn.addEventListener("click", () => {
    stopNarration();
    runBacks++;
    // A failed run retries with a freshly generating quiz (same attempt,
    // newly minted salt), adopted while the new run plays. The salt is
    // a fresh nonce per restart — never a deterministic per-retry tag —
    // so two separate plays of the marker never serve the same quiz.
    const runbackSalt = (opts.mintSalt ?? mintQuizSalt)();
    refreshQuiz(
      generateQuiz(run.marker, {
        attempt: run.attempt,
        salt: runbackSalt,
      }),
      { attempt: run.attempt, salt: runbackSalt },
    );
    // Re-bless the narration element inside the retry gesture before
    // the new run's narration starts.
    primeNarration(run.marker.id);
    startRun();
  });
  root.querySelector("#game-quit")!.addEventListener("click", () => {
    cleanup();
    onQuit();
  });

  startRun();
  return cleanup;
}

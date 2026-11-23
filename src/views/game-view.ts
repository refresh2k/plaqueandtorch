/**
 * Mini-game view: the parameterized runner core, era-skinned, with TTS
 * narration playing alone — no music. The run lasts as long as the
 * story; collecting 85% of the run's stars by story end reaches the
 * quiz, crashing (or falling short) restarts the whole run.
 * Tap anywhere (or Space) to jump — the whole screen is the button.
 */
import { STAR_PASS_RATE } from "../game-config.js";
import {
  enterRunFocus,
  releaseRunFocusThenScroll,
  type RunFocus,
} from "../run-focus.js";
import {
  createRun,
  evaluateStoryEnd,
  jump,
  renderRun,
  stepRun,
  WORLD_H,
  WORLD_W,
  type RunState,
} from "../engine.js";
import { hashString } from "../geo.js";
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

export interface RunContext {
  marker: Marker;
  story: StoryScript;
  quiz: GeneratedQuiz;
  attempt: number;
}

export function mountGame(
  root: HTMLElement,
  run: RunContext,
  onSurvived: () => void,
  onQuit: () => void,
): () => void {
  const seed = hashString(`run:${run.marker.id}:${run.attempt}`);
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

  const engineKind = narratorKind(run.marker.id);
  const engineLabel =
    engineKind === "narration-file"
      ? "Storyteller voice"
      : engineKind === "web-speech"
        ? "Web Speech"
        : "silent";

  root.innerHTML = `<div class="panel game-panel" id="game-panel" tabindex="-1">
    <h2>${escapeHtml(run.marker.title)}</h2>
    <p class="progress-line" id="game-sub"></p>
    <p class="progress-line">Narration: ${badgeHtml(run.story.source, run.story.modelNote)} ·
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

  const panel = root.querySelector("#game-panel") as HTMLElement;
  const canvas = root.querySelector("#game-canvas") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const clock = root.querySelector("#game-clock") as HTMLElement;
  const starsEl = root.querySelector("#game-stars") as HTMLElement;
  const hint = root.querySelector("#game-hint") as HTMLElement;
  const sub = root.querySelector("#game-sub") as HTMLElement;
  const narrLine = root.querySelector("#narr-line") as HTMLElement;
  const retryBtn = root.querySelector("#game-retry") as HTMLButtonElement;

  const JUMP_HINT = "Tap anywhere / Space to jump";
  let runBacks = 0;
  const updateSub = (): void => {
    sub.textContent =
      `${ERA_LABELS[run.marker.era]} · collect ${passPct}% of the stars ` +
      `before the story ends · attempt ${run.attempt + 1}${runBacks > 0 ? ` · retry ${runBacks}` : ""}`;
  };
  updateSub();

  const storyQuote = `“${run.story.text.slice(0, 160)}${run.story.text.length > 160 ? "…" : ""}”`;
  narrLine.textContent = storyQuote;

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
    void enterRunFocus(panel, document).then((f) => {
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
   * scores running/survived runs.
   */
  const finishRun = (): void => {
    if (cleaned) return;
    if (state.status !== "running" && state.status !== "survived") return;
    cancelAnimationFrame(raf);
    const passed = evaluateStoryEnd(state);
    updateHud();
    if (passed) {
      cleanup();
      onSurvived();
      return;
    }
    state.status = "failed";
    renderRun(ctx, state, run.marker.era, WORLD_W, WORLD_H);
    failRun(
      "Short of stars — run it back ↓",
      `Collected ${state.starsCollected}/${state.stars.length} — ` +
        `need ${passPct}%. Run it back — the story replays in full.`,
    );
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
      if (gen !== narrationGeneration() || cleaned || silentRun) return;
      finishRun();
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
    renderRun(ctx, state, run.marker.era, WORLD_W, WORLD_H);
    updateHud();
    if (state.status === "running") {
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

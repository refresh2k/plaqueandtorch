/**
 * Mini-game view: the parameterized runner core, era-skinned, with TTS
 * narration and the era motif playing through the run. Survive to the end
 * of the story to reach the quiz; crash and the whole run restarts.
 * Tap anywhere (or Space) to jump — the whole screen is the button.
 */
import { RUN_DURATION_S } from "../game-config.js";
import { enterRunFocus, type RunFocus } from "../run-focus.js";
import {
  createRun,
  jump,
  renderRun,
  stepRun,
  WORLD_H,
  WORLD_W,
  type RunState,
} from "../engine.js";
import { hashString } from "../geo.js";
import { MotifPlayer } from "../music.js";
import { narrate, narratorKind, stopNarration } from "../narrator.js";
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
  let state: RunState = createRun(seed);
  const music = new MotifPlayer();
  let raf = 0;
  let last = 0;
  let narration: Promise<unknown> | null = null;
  let cleaned = false;

  const engineKind = narratorKind(run.marker.id);
  const engineLabel =
    engineKind === "gemini-tts"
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
      `${ERA_LABELS[run.marker.era]} · survive ${RUN_DURATION_S}s while the ` +
      `story plays · attempt ${run.attempt + 1}${runBacks > 0 ? ` · retry ${runBacks}` : ""}`;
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
    music.stop();
    stopNarration();
    window.removeEventListener("keydown", onKey);
    root.removeEventListener("pointerdown", onTap);
  };

  const startRun = (): void => {
    // First, while the run-start gesture is still fresh for the API.
    engageFocus();
    state = createRun(seed + (state.t > 0 ? 7919 : 0));
    retryBtn.hidden = true;
    hint.textContent = JUMP_HINT;
    narrLine.textContent = storyQuote;
    updateSub();
    music.start(run.marker.era, 1);
    narration = narrate(run.story.text, run.marker.id);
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
    clock.textContent = `${Math.min(state.t, RUN_DURATION_S).toFixed(1)}s`;
    starsEl.textContent = `★ ${state.starsCollected}/${state.stars.length}`;
    if (state.status === "running") {
      raf = requestAnimationFrame(frame);
    } else if (state.status === "survived") {
      music.stop();
      void narration?.then(() => {
        if (!cleaned) {
          cleanup();
          onSurvived();
        }
      });
      // Don't gate on narration tail: advance after a short beat regardless.
      window.setTimeout(() => {
        if (!cleaned) {
          cleanup();
          onSurvived();
        }
      }, 1200);
    } else {
      music.stop();
      stopNarration();
      retryBtn.hidden = false;
      hint.textContent = "Crashed — run it back ↓";
      narrLine.textContent = "The torch dropped. Run it back — the story replays in full.";
      // The attempt is over: drop fullscreen/the scroll lock first, then
      // bring the retry row on screen. Retry re-engages focus as a gesture.
      releaseFocus();
      retryBtn.scrollIntoView({ block: "nearest" });
    }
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
    startRun();
  });
  root.querySelector("#game-quit")!.addEventListener("click", () => {
    cleanup();
    onQuit();
  });

  startRun();
  return cleanup;
}

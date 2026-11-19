/**
 * Mini-game view: the parameterized Flappy core, era-skinned, with TTS
 * narration and the era motif playing through the run. Survive to the end
 * of the story to reach the quiz; crash and the whole run restarts.
 */
import { RUN_DURATION_S } from "../game-config.js";
import {
  createRun,
  flap,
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

  root.innerHTML = `<div class="panel">
    <h2>${escapeHtml(run.marker.title)}</h2>
    <p class="progress-line">${escapeHtml(ERA_LABELS[run.marker.era])} ·
      survive ${RUN_DURATION_S}s while the story plays · attempt ${run.attempt + 1}</p>
    <p class="progress-line">Narration: ${badgeHtml(run.story.source, run.story.modelNote)} ·
      engine: ${narratorKind() === "web-speech" ? "Web Speech" : narratorKind()}</p>
    <div class="game-hud">
      <span id="game-clock">0.0s</span>
      <span>Click / Space to flap</span>
    </div>
    <div class="game-wrap"><canvas id="game-canvas" width="${WORLD_W}" height="${WORLD_H}"></canvas></div>
    <p class="narration-line" id="narr-line"></p>
    <div class="btn-row">
      <button class="btn btn--ghost" id="game-quit">Abandon run</button>
      <button class="btn" id="game-retry" hidden>Run it back</button>
    </div>
  </div>`;

  const canvas = root.querySelector("#game-canvas") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const clock = root.querySelector("#game-clock") as HTMLElement;
  const narrLine = root.querySelector("#narr-line") as HTMLElement;
  const retryBtn = root.querySelector("#game-retry") as HTMLButtonElement;

  narrLine.textContent = `“${run.story.text.slice(0, 160)}${run.story.text.length > 160 ? "…" : ""}”`;

  // Playtest instrumentation (dev server only; absent from prod builds).
  if (import.meta.env.DEV) {
    (window as unknown as { __ptGame?: unknown }).__ptGame = {
      state: () => state,
      flap: () => flap(state),
    };
  }

  const cleanup = (): void => {
    if (cleaned) return;
    cleaned = true;
    cancelAnimationFrame(raf);
    music.stop();
    stopNarration();
    window.removeEventListener("keydown", onKey);
  };

  const startRun = (): void => {
    state = createRun(seed + (state.t > 0 ? 7919 : 0));
    retryBtn.hidden = true;
    music.start(run.marker.era, 1);
    narration = narrate(run.story.text);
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
    if (state.status === "flying") {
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
      narrLine.textContent = "The torch dropped. Run it back — the story replays in full.";
    }
  };

  const onKey = (e: KeyboardEvent): void => {
    if (e.code === "Space" || e.code === "ArrowUp") {
      e.preventDefault();
      flap(state);
    }
  };

  canvas.addEventListener("click", () => flap(state));
  window.addEventListener("keydown", onKey);
  retryBtn.addEventListener("click", () => {
    stopNarration();
    startRun();
  });
  root.querySelector("#game-quit")!.addEventListener("click", () => {
    cleanup();
    onQuit();
  });

  startRun();
  return cleanup;
}

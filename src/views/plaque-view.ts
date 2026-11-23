/**
 * Plaque screen — step 0 of every run. The inscription renders as real DOM
 * text over a random-per-marker blank template. This screen IS the
 * generation window: story + quiz prep run in the background while the
 * player reads. No loading spinner.
 *
 * Tapping the plaque pops it big full-screen (tarot-card style), fitted at
 * the larger size; it stays up until dismissed — reading takes time.
 */
import { primeNarration } from "../narrator.js";
import { buildQuizLocally, generateQuiz } from "../quiz.js";
import { buildStoryFallback, writeStory } from "../story.js";
import { stripMarkdown } from "../story.js";
import type { GeneratedQuiz, Marker, StoryScript } from "../types.js";
import { escapeHtml } from "./common.js";
import { fitPlaqueText } from "./plaque-fit.js";
import { templateFor, type PlaqueTemplate } from "./plaques.js";

export interface RunPrep {
  story: StoryScript;
  quiz: GeneratedQuiz;
  /**
   * Attempt 0's background quiz generation, in flight or ready — the run
   * adopts it while playing, so a tap that beat prep still quizzes the
   * AI result when it lands mid-run. Absent only when prep's generation
   * failed outright; the run start then kicks off a fresh attempt-0
   * flight of its own (Run X8).
   */
  quizPromise?: Promise<GeneratedQuiz>;
}

/**
 * Longest a tap waits on still-pending prep before the run starts with
 * local fallbacks — the tap is never a dead end, however long the live
 * steps stall. Matches the per-step AI bounds, so a working cloud step
 * (which settles inside its own 8 s) is never preempted.
 */
export const PREP_CLICK_TIMEOUT_MS = 8000;

export interface PlaqueViewOptions {
  /** Override the tap fallback wait (tests). Defaults to 8 s. */
  prepTimeoutMs?: number;
}

function plaqueFrameHtml(
  template: PlaqueTemplate,
  title: string,
  paras: string[],
  extraTextClass: string,
): string {
  const b = template.box;
  return `<div class="plaque-frame">
      <img src="${template.src}" alt="Blank historical marker" />
      <div class="plaque-text ${template.portrait ? "plaque-text--portrait" : "plaque-text--landscape"}${extraTextClass}"
        style="left:${b.left}%;top:${b.top}%;width:${b.width}%;height:${b.height}%">
        <h3>${title}</h3>
        ${paras.join("")}
      </div>
    </div>`;
}

/** Refit while mounted; the listener removes itself once detached. */
function refitOnResize(el: HTMLElement): void {
  const onResize = (): void => {
    if (!el.isConnected) {
      window.removeEventListener("resize", onResize);
      return;
    }
    fitPlaqueText(el);
  };
  window.addEventListener("resize", onResize);
}

/**
 * Fit now (cheap; covers the cached-image case) and refit once the frame
 * image loads, since the text box has no real size until the image gives
 * the frame its height. Without the load refit, every inscription would
 * shrink to the floor against a zero-height box.
 */
function fitWhenLaidOut(frame: HTMLElement | null, text: HTMLElement): void {
  fitPlaqueText(text);
  refitOnResize(text);
  const img = frame?.querySelector("img") as HTMLImageElement | null;
  if (!img) return;
  if (img.complete && img.naturalWidth > 0) {
    fitPlaqueText(text);
  } else {
    img.addEventListener("load", () => fitPlaqueText(text), { once: true });
  }
}

function openPlaqueFocus(
  template: PlaqueTemplate,
  title: string,
  paras: string[],
  markerId: string,
): void {
  const overlay = document.createElement("div");
  overlay.className = "plaque-focus";
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-label", `Enlarged marker ${markerId}`);
  overlay.innerHTML = `<div class="plaque-focus-card">
      ${plaqueFrameHtml(template, title, paras, " plaque-text--focus")}
    </div>
    <button class="plaque-focus-x" aria-label="Close enlarged marker">×</button>`;
  const dismiss = (): void => {
    window.removeEventListener("keydown", onKey);
    overlay.remove();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === "Escape") dismiss();
  };
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) dismiss();
  });
  overlay.querySelector(".plaque-focus-x")!.addEventListener("click", dismiss);
  window.addEventListener("keydown", onKey);
  document.body.appendChild(overlay);
  const text = overlay.querySelector(".plaque-text") as HTMLElement | null;
  if (text) {
    fitWhenLaidOut(
      overlay.querySelector(".plaque-frame") as HTMLElement | null,
      text,
    );
  }
}

export function mountPlaque(
  root: HTMLElement,
  marker: Marker,
  onPlay: (prep: RunPrep) => void,
  onBack: () => void,
  opts: PlaqueViewOptions = {},
): void {
  const template = templateFor(marker);

  // Generation window: prep starts the moment the plaque renders, so it
  // is usually done before the tap — and the tap can then start the run
  // synchronously, inside its own user activation (see below). Each step
  // settles independently: a rejected step leaves its slot empty and the
  // local fallback fills it, so prep itself never rejects.
  let prepReady: RunPrep | null = null;
  let started = false;
  let storySettled: StoryScript | null = null;
  let quizSettled: GeneratedQuiz | null = null;
  let quizFailed = false;
  const quizFlight = generateQuiz(marker, { attempt: 0 });
  const localPrep = (): RunPrep => {
    const prep: RunPrep = {
      story: storySettled ?? buildStoryFallback(marker),
      quiz: quizSettled ?? buildQuizLocally(marker, { attempt: 0 }),
    };
    // The attempt-0 quiz flight rides into the run (in flight or ready
    // both adopt); only an outright failure leaves the slot empty, and
    // the run start then kicks off a fresh attempt-0 flight of its own.
    if (!quizFailed) prep.quizPromise = quizFlight;
    return prep;
  };
  const startRun = (prep: RunPrep): void => {
    if (started) return;
    started = true;
    prepReady = prep;
    onPlay(prep);
  };
  const prepPromise = Promise.all([
    writeStory(marker).then(
      (story) => {
        storySettled = story;
      },
      () => {},
    ),
    quizFlight.then(
      (quiz) => {
        quizSettled = quiz;
      },
      () => {
        quizFailed = true;
      },
    ),
  ]).then((): RunPrep => {
    const prep: RunPrep = localPrep();
    prepReady = prep;
    return prep;
  });

  const paras = stripMarkdown(marker.inscription)
    .split(/\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  const title = escapeHtml(marker.title);
  const paraHtml = paras.map((p) => `<p>${escapeHtml(p)}</p>`);

  root.innerHTML = `<div class="panel">
    <h2>Stop ${escapeHtml(marker.id.toUpperCase())} — read the marker</h2>
    <p class="progress-line">${escapeHtml(marker.location)} ·
      <a class="src-link" href="${escapeHtml(marker.source)}" target="_blank" rel="noopener">source ↗</a>
      ${marker.fullText ? "" : `<span class="summary-flag">Summary — full text not found</span>`}</p>
  </div>
  <div class="plaque-card">
    <div class="plaque-frame plaque-frame--tap" role="button" tabindex="0"
      title="Tap to enlarge" aria-label="Enlarge the marker to read it big">
      <img src="${template.src}" alt="Blank historical marker" />
      <div class="plaque-text ${template.portrait ? "plaque-text--portrait" : "plaque-text--landscape"}"
        style="left:${template.box.left}%;top:${template.box.top}%;width:${template.box.width}%;height:${template.box.height}%">
        <h3>${title}</h3>
        ${paraHtml.join("")}
      </div>
    </div>
    <div class="plaque-meta">
      <span>${escapeHtml(marker.county)} · ${escapeHtml(marker.state)}</span>
      <span>Template: ${escapeHtml(template.id)}</span>
    </div>
    <p class="plaque-hint">Tap the plaque to read it big.</p>
  </div>
  <div class="btn-row">
    <button class="btn" id="plaque-play">Carry the torch — play the run</button>
    <button class="btn btn--ghost" id="plaque-back">Back to map</button>
  </div>`;

  const text = root.querySelector(".plaque-text") as HTMLElement | null;
  const frame = root.querySelector(".plaque-frame") as HTMLElement | null;
  if (text) {
    fitWhenLaidOut(frame, text);
  }

  if (frame) {
    const open = (): void =>
      openPlaqueFocus(template, title, paraHtml, marker.id.toUpperCase());
    frame.addEventListener("click", open);
    frame.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        open();
      }
    });
  }

  root.querySelector("#plaque-back")!.addEventListener("click", onBack);
  root.querySelector("#plaque-play")!.addEventListener("click", () => {
    // Bless the run's narration element inside the tap, then start the
    // run on the same stack when prep already finished while the player
    // read: the audible play() keeps the tap's user activation, which a
    // play() after an async gap loses on strict Android Chrome. Only a
    // tap that beats prep starts async: as soon as prep settles, or —
    // the tap is never a dead end — on local fallbacks once the bounded
    // wait elapses. The guard keeps the two racers to one start.
    primeNarration(marker.id);
    if (prepReady) {
      onPlay(prepReady);
    } else {
      const timer = setTimeout(
        () => startRun(localPrep()),
        opts.prepTimeoutMs ?? PREP_CLICK_TIMEOUT_MS,
      );
      void prepPromise.then(
        (prep) => {
          clearTimeout(timer);
          startRun(prep);
        },
        () => {
          clearTimeout(timer);
          startRun(localPrep());
        },
      );
    }
  });
}

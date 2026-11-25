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
import { buildQuizLocally, generateQuiz, mintQuizSalt } from "../quiz.js";
import { buildStoryFallback, writeStory } from "../story.js";
import { stripMarkdown } from "../story.js";
import type { GeneratedQuiz, Marker, StoryScript } from "../types.js";
import { escapeHtml } from "./common.js";
import { desktopShellHtml, isDesktopViewport } from "./desktop.js";
import { fitPlaqueText } from "./plaque-fit.js";
import { templateFor, type PlaqueTemplate } from "./plaques.js";

export interface RunPrep {
  story: StoryScript;
  quiz: GeneratedQuiz;
  /**
   * This run start's quiz salt, minted fresh on every plaque entry —
   * initial play and fresh re-entry alike. The attempt-0 flight and its
   * local stand-in share it; a retry mints a new one, so no two starts
   * ever serve the same quiz.
   */
  quizSalt: string;
  /**
   * Attempt 0's background quiz generation, in flight or ready — the run
   * adopts it while playing, so a tap that beat prep still quizzes the
   * AI result when it lands mid-run. Absent only when prep's generation
   * failed outright; the run start then kicks off a fresh attempt-0
   * flight of its own (Run X8).
   */
  quizPromise?: Promise<GeneratedQuiz>;
  /**
   * Attempt 0's background story generation, still in flight — the run
   * adopts it when it lands (display + voice for future narrations;
   * sizing stays locked to the start story). Absent when the story
   * already settled (it is `story` then) or the flight failed outright.
   */
  storyPromise?: Promise<StoryScript>;
}

export interface PlaqueViewOptions {
  /** Override the minted run-start quiz salt (tests). */
  quizSalt?: string;
}

export interface PlaqueDesktopInput {
  marker: Marker;
  template: PlaqueTemplate;
  /** Escaped marker title. */
  title: string;
  /** Escaped inscription paragraphs as `<p>` blocks. */
  paraHtml: string[];
}

/**
 * Desktop (≥1024px) plaque composition: the artifact image fills the stage
 * while the rail carries the head, the inscription as readable text, and
 * the run actions full-height. Same control ids as mobile.
 */
export function plaqueDesktopHtml(p: PlaqueDesktopInput): string {
  const m = p.marker;
  const t = p.template;
  const b = t.box;
  return desktopShellHtml(
    `<div class="plaque-card plaque-card--stage">
      <div class="plaque-frame plaque-frame--tap" role="button" tabindex="0"
        title="Tap to enlarge" aria-label="Enlarge the marker to read it big">
        <img src="${t.src}" alt="Blank historical marker" />
        <div class="plaque-text ${t.portrait ? "plaque-text--portrait" : "plaque-text--landscape"}"
          style="left:${b.left}%;top:${b.top}%;width:${b.width}%;height:${b.height}%">
          <h3>${p.title}</h3>
          ${p.paraHtml.join("")}
        </div>
      </div>
      <div class="plaque-meta">
        <span>${escapeHtml(m.county)} · ${escapeHtml(m.state)}</span>
        <span>Template: ${escapeHtml(t.id)}</span>
      </div>
      <p class="plaque-hint">Tap the plaque to read it big.</p>
    </div>`,
    `<div class="rail-head">
      <h2>Stop ${escapeHtml(m.id.toUpperCase())} — read the marker</h2>
      <p class="progress-line">${escapeHtml(m.location)} ·
        <a class="src-link" href="${escapeHtml(m.source)}" target="_blank" rel="noopener">source ↗</a>
        ${m.fullText ? "" : `<span class="summary-flag">Summary — full text not found</span>`}</p>
    </div>
    <div class="rail-fill">
      <div class="plaque-reading">
        <h3>${p.title}</h3>
        ${p.paraHtml.join("")}
      </div>
    </div>
    <div class="btn-row rail-actions">
      <button class="btn" id="plaque-play">Carry the torch — play the run</button>
      <button class="btn btn--ghost" id="plaque-back">Back to map</button>
    </div>`,
    "dt-plaque",
  );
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
  // is usually done before the tap. The tap itself never waits on it:
  // the run starts synchronously with settled-or-fallback prep and
  // adopts the still-flying steps as they land — a slow cloud quiz
  // round-trip must never hold the tap. Each step settles independently:
  // a rejected step leaves its slot empty and the local fallback fills
  // it. The quiz salt is minted once per entry: the attempt-0 flight
  // and its stand-in share this start's salt, and every fresh re-entry
  // mints a new one.
  let started = false;
  const quizSalt = opts.quizSalt ?? mintQuizSalt();
  let storySettled: StoryScript | null = null;
  let quizSettled: GeneratedQuiz | null = null;
  let storyFailed = false;
  let quizFailed = false;
  const storyFlight = writeStory(marker);
  const quizFlight = generateQuiz(marker, { attempt: 0, salt: quizSalt });
  void storyFlight.then(
    (story) => {
      storySettled = story;
    },
    () => {
      storyFailed = true;
    },
  );
  void quizFlight.then(
    (quiz) => {
      quizSettled = quiz;
    },
    () => {
      quizFailed = true;
    },
  );
  const localPrep = (): RunPrep => {
    const prep: RunPrep = {
      story: storySettled ?? buildStoryFallback(marker),
      quiz: quizSettled ?? buildQuizLocally(marker, { attempt: 0, salt: quizSalt }),
      quizSalt,
    };
    // Still-flying steps ride into the run for late adoption; a settled
    // story is already `story`, and only an outright failure leaves a
    // slot empty (the run start then kicks off a fresh attempt-0 quiz
    // flight of its own).
    if (!storyFailed && !storySettled) prep.storyPromise = storyFlight;
    if (!quizFailed) prep.quizPromise = quizFlight;
    return prep;
  };
  const startRun = (prep: RunPrep): void => {
    if (started) return;
    started = true;
    onPlay(prep);
  };

  const paras = stripMarkdown(marker.inscription)
    .split(/\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  const title = escapeHtml(marker.title);
  const paraHtml = paras.map((p) => `<p>${escapeHtml(p)}</p>`);

  // Desktop (≥1024px): the artifact image in the stage, head + readable
  // inscription + actions filling the rail. Mobile markup below is untouched.
  const desktop = isDesktopViewport();
  if (desktop) {
    root.classList.add("view-dt");
    root.innerHTML = plaqueDesktopHtml({ marker, template, title, paraHtml });
  } else {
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
  }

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
    // run on the same stack — always, whether or not prep finished
    // while the player read. The tap never awaits the story or quiz
    // flights: the run starts at once with settled-or-fallback prep and
    // adopts the still-flying steps as they land. The audible play()
    // keeps the tap's user activation (which a play() after an async
    // gap loses on strict Android Chrome), and the guard keeps a
    // double-tap to one start.
    primeNarration(marker.id);
    startRun(localPrep());
  });
}

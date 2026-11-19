/**
 * Plaque screen — step 0 of every run. The inscription renders as real DOM
 * text over a random-per-marker blank template. This screen IS the
 * generation window: story + quiz prep run in the background while the
 * player reads. No loading spinner.
 */
import { generateQuiz } from "../quiz.js";
import { writeStory } from "../story.js";
import { stripMarkdown } from "../story.js";
import type { GeneratedQuiz, Marker, StoryScript } from "../types.js";
import { escapeHtml } from "./common.js";
import { templateFor } from "./plaques.js";

export interface RunPrep {
  story: StoryScript;
  quiz: GeneratedQuiz;
}

export function mountPlaque(
  root: HTMLElement,
  marker: Marker,
  onPlay: (prep: RunPrep) => void,
  onBack: () => void,
): void {
  const template = templateFor(marker);
  const b = template.box;

  // Generation window: prep starts the moment the plaque renders.
  const prepPromise = Promise.all([
    writeStory(marker),
    generateQuiz(marker),
  ]).then(([story, quiz]): RunPrep => ({ story, quiz }));

  const paras = stripMarkdown(marker.inscription)
    .split(/\n+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  root.innerHTML = `<div class="panel">
    <h2>Stop ${escapeHtml(marker.id.toUpperCase())} — read the marker</h2>
    <p class="progress-line">${escapeHtml(marker.location)} ·
      <a class="src-link" href="${escapeHtml(marker.source)}" target="_blank" rel="noopener">source ↗</a>
      ${marker.fullText ? "" : `<span class="summary-flag">Summary — full text not found</span>`}</p>
  </div>
  <div class="plaque-card">
    <div class="plaque-frame">
      <img src="${template.src}" alt="Blank historical marker" />
      <div class="plaque-text ${template.portrait ? "plaque-text--portrait" : "plaque-text--landscape"}"
        style="left:${b.left}%;top:${b.top}%;width:${b.width}%;height:${b.height}%">
        <h3>${escapeHtml(marker.title)}</h3>
        ${paras.map((p) => `<p>${escapeHtml(p)}</p>`).join("")}
      </div>
    </div>
    <div class="plaque-meta">
      <span>${escapeHtml(marker.county)} · ${escapeHtml(marker.state)}</span>
      <span>Template: ${escapeHtml(template.id)}</span>
    </div>
  </div>
  <div class="btn-row">
    <button class="btn" id="plaque-play">Carry the torch — play the run</button>
    <button class="btn btn--ghost" id="plaque-back">Back to map</button>
  </div>`;

  root.querySelector("#plaque-back")!.addEventListener("click", onBack);
  root.querySelector("#plaque-play")!.addEventListener("click", () => {
    void prepPromise.then(onPlay);
  });
}

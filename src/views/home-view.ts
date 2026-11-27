/**
 * Starting-point entry — first run only. The player TYPES a place (no GPS,
 * no permission); the offline place index resolves it to a map center. The
 * typed place never leaves the device. Type-ahead suggestion chips mirror
 * the Brass Booth's birth-place step: city chips read "Lafayette, LA", ZIP
 * chips "70507 · Lafayette, LA", and an exact 5-digit ZIP confirms
 * immediately with no chip-picking step. A saved ZIP label pasted back in
 * re-confirms on submit, so the pre-filled starting point just works.
 */
import {
  exactZipHit,
  loadPlaces,
  searchPlaces,
  type PlaceHit,
} from "../data/places.js";
import { homeLitCircle } from "../fog.js";
import { activeMarkers } from "../marker-sets.js";
import type { GameProgress, LitCircle } from "../types.js";
import { escapeHtml } from "./common.js";

export function mountHometown(
  root: HTMLElement,
  progress: GameProgress,
  save: (p: GameProgress) => Promise<void>,
  onDone: () => void,
  onSetup?: () => void,
): void {
  root.innerHTML = `<section class="start-hero">
    <div class="panel start-panel">
      <div class="start-emblem" aria-hidden="true">
        <svg viewBox="0 0 48 48" width="44" height="44" fill="none" xmlns="http://www.w3.org/2000/svg">
          <circle cx="24" cy="24" r="23" stroke="rgba(232,185,79,0.28)" stroke-width="1.2"/>
          <path d="M24 9c3.8 5.2 9 9.1 9 15.2a9 9 0 1 1-18 0C15 18.1 20.2 14.2 24 9Z" fill="url(#pt-start-flame)"/>
          <path d="M24 16.5c2 2.8 4.2 5 4.2 8a4.2 4.2 0 1 1-8.4 0c0-3 2.2-5.2 4.2-8Z" fill="#FFF7D6"/>
          <rect x="21.5" y="33.5" width="5" height="6.5" rx="2" fill="#D8AF47"/>
          <defs>
            <linearGradient id="pt-start-flame" x1="24" y1="9" x2="24" y2="33.2" gradientUnits="userSpaceOnUse">
              <stop stop-color="#FFE599"/>
              <stop offset="0.55" stop-color="#F59E0B"/>
              <stop offset="1" stop-color="#D97706"/>
            </linearGradient>
          </defs>
        </svg>
      </div>
      <h2>Pick your starting point</h2>
      <p class="start-lead">Type your starting point. The map lights up around it</p>
      <div class="start-form">
        <label class="field" for="start-input">Starting point</label>
        <div class="start-input-row">
          <input type="text" id="start-input" placeholder="e.g. 70507 or Lafayette, LA"
            autocomplete="off" value="${progress.hometown ? escapeHtml(progress.hometown.label) : ""}" />
          <button class="btn" id="start-find">Light the map</button>
        </div>
      </div>
      <div id="start-results"></div>
      <div class="start-pills" aria-hidden="true">
        <span>Works offline</span>
        <span>Stays on your phone</span>
        <span>Roadside historical markers</span>
      </div>
      <p class="start-setup">
        <button type="button" class="start-setup-link" id="start-setup">Keep the quiz on your device — set up Chrome's built-in AI</button>
      </p>
    </div>
  </section>`;
  const input = root.querySelector("#start-input") as HTMLInputElement;
  const results = root.querySelector("#start-results") as HTMLElement;

  const choose = (hit: PlaceHit): void => {
    const home = (): LitCircle => homeLitCircle(hit.lat, hit.lng, activeMarkers());
    const next: GameProgress = {
      ...progress,
      hometown: { label: hit.label, lat: hit.lat, lng: hit.lng },
      lit: progress.hometown ? progress.lit : [home()],
    };
    // Re-homing resets fog to the new home circle.
    if (progress.hometown && progress.hometown.label !== hit.label) {
      next.lit = [home()];
    }
    void save(next).then(onDone);
  };

  // Stale-guard: keystrokes overlap the async index load, so only the
  // latest search may paint.
  let seq = 0;
  const search = async (fromSubmit: boolean): Promise<void> => {
    const query = input.value.trim();
    const my = ++seq;
    if (query.length < 2) {
      results.innerHTML = fromSubmit
        ? `<p class="error">Type at least 2 characters.</p>`
        : "";
      return;
    }
    const hits = searchPlaces(await loadPlaces(), query, 3);
    if (my !== seq) return;
    const zip = exactZipHit(hits, query, { labelOk: fromSubmit });
    if (zip) {
      choose(zip);
      return;
    }
    if (hits.length === 0) {
      results.innerHTML = `<p class="error">No match.
        Try a city name, a state name, or a 5-digit ZIP
        (e.g. 70507 or Natchez, MS).</p>`;
      return;
    }
    results.innerHTML = `<div class="chips">${hits
      .map(
        (h, i) =>
          `<button type="button" class="chip" data-i="${i}">${escapeHtml(h.chip)}</button>`,
      )
      .join("")}</div>`;
    results.querySelectorAll("button").forEach((b) => {
      b.addEventListener("click", () => choose(hits[Number((b as HTMLElement).dataset.i)] as PlaceHit));
    });
  };

  root.querySelector("#start-find")!.addEventListener("click", () => void search(true));
  if (onSetup) {
    root.querySelector("#start-setup")?.addEventListener("click", onSetup);
  }
  input.addEventListener("input", () => void search(false));
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") void search(true);
  });
  input.focus();
}

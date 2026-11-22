/**
 * Starting-point entry — first run only. The player TYPES a place (no GPS,
 * no permission); the offline place index resolves it to a map center. The
 * typed place never leaves the device. Type-ahead suggestion chips mirror
 * the Brass Booth's birth-place step: city chips read "Lafayette, LA", ZIP
 * chips "70507 · Lafayette, LA", and an exact 5-digit ZIP confirms
 * immediately with no chip-picking step.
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
): void {
  root.innerHTML = `<div class="panel">
    <h2>Pick your starting point</h2>
    <p>Type your starting point. The map lights up around it — no GPS, no location
    permission, nothing leaves this device.</p>
    <label class="field" for="start-input">Starting point</label>
    <input type="text" id="start-input" placeholder="e.g. 70507 or Lafayette, LA"
      autocomplete="off" value="${progress.hometown ? escapeHtml(progress.hometown.label) : ""}" />
    <div id="start-results"></div>
    <div class="btn-row"><button class="btn" id="start-find">Light the map</button></div>
  </div>`;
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
    const zip = exactZipHit(hits, query);
    if (zip) {
      choose(zip);
      return;
    }
    if (hits.length === 0) {
      results.innerHTML = `<p class="error">No match in the offline gazetteer.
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
  input.addEventListener("input", () => void search(false));
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") void search(true);
  });
  input.focus();
}

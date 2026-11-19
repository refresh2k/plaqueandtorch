/**
 * Hometown entry — first run only. The player TYPES a hometown (no GPS, no
 * permission); the offline gazetteer resolves it to a map center. The
 * typed hometown never leaves the device.
 */
import { lookupHometown, type GazetteerHit } from "../data/gazetteer.js";
import { homeLitCircle } from "../fog.js";
import type { GameProgress } from "../types.js";
import { escapeHtml } from "./common.js";

export function mountHometown(
  root: HTMLElement,
  progress: GameProgress,
  save: (p: GameProgress) => Promise<void>,
  onDone: () => void,
): void {
  root.innerHTML = `<div class="panel">
    <h2>Where is home?</h2>
    <p>Type your hometown. The map lights up around it — no GPS, no location
    permission, nothing leaves this device. A city, a town, or a whole state
    all work.</p>
    <label class="field" for="home-input">Hometown</label>
    <input type="text" id="home-input" placeholder="e.g. Lafayette, LA"
      autocomplete="off" value="${progress.hometown ? escapeHtml(progress.hometown.label) : ""}" />
    <div class="btn-row"><button class="btn" id="home-find">Light the map</button></div>
    <div id="home-results"></div>
  </div>`;
  const input = root.querySelector("#home-input") as HTMLInputElement;
  const results = root.querySelector("#home-results") as HTMLElement;

  const choose = (hit: GazetteerHit): void => {
    const next: GameProgress = {
      ...progress,
      hometown: { label: hit.label, lat: hit.lat, lng: hit.lng },
      lit: progress.hometown ? progress.lit : [homeLitCircle(hit.lat, hit.lng)],
    };
    // Re-homing resets fog to the new home circle.
    if (progress.hometown && progress.hometown.label !== hit.label) {
      next.lit = [homeLitCircle(hit.lat, hit.lng)];
    }
    void save(next).then(onDone);
  };

  const search = (): void => {
    const hits = lookupHometown(input.value);
    if (hits.length === 0) {
      results.innerHTML = `<p class="error">No match in the offline gazetteer.
        Try “City, ST” (e.g. Natchez, MS) or a state name.</p>`;
      return;
    }
    if (hits.length === 1) {
      choose(hits[0] as GazetteerHit);
      return;
    }
    results.innerHTML = `<p>Several places share that name — pick yours:</p>
      <ul class="candidates">${hits
        .map((h, i) => `<li><button data-i="${i}">${escapeHtml(h.label)}</button></li>`)
        .join("")}</ul>`;
    results.querySelectorAll("button").forEach((b) => {
      b.addEventListener("click", () => choose(hits[Number((b as HTMLElement).dataset.i)] as GazetteerHit));
    });
  };

  root.querySelector("#home-find")!.addEventListener("click", search);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") search();
  });
  input.focus();
}

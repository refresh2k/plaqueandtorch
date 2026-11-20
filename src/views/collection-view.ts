/**
 * Collection screen: markers conquered, states/counties lit, streaks, and
 * the shelf of unique reward cards earned from finished quests.
 */
import { cardHtml } from "../cards.js";
import { countyLabel, getMarker } from "../markers.js";
import { activeMarkers, activeMarkerSet } from "../marker-sets.js";
import type { GameProgress } from "../types.js";
import { escapeHtml, topnavHtml, wireTopnav } from "./common.js";

export function mountCollection(
  root: HTMLElement,
  progress: GameProgress,
  go: (r: "map" | "collection") => void,
  onReset: () => void,
): void {
  const conqueredNames = progress.conquered.map(
    (id) => getMarker(id)?.title ?? id,
  );
  const questsDone = progress.quests.filter((q) => q.completedAt).length;

  root.innerHTML = `${topnavHtml("collection")}
  <div class="panel">
    <h2>Collection</h2>
    <div class="stat-grid">
      <div class="stat"><b>${progress.conquered.length}</b><span>markers</span></div>
      <div class="stat"><b>${progress.litCounties.length}</b><span>counties lit</span></div>
      <div class="stat"><b>${progress.litStates.length}</b><span>states lit</span></div>
      <div class="stat"><b>${questsDone}</b><span>quests done</span></div>
      <div class="stat"><b>${progress.streakCurrent}</b><span>streak</span></div>
      <div class="stat"><b>${progress.streakBest}</b><span>best streak</span></div>
    </div>
    <h3>Conquered markers</h3>
    ${conqueredNames.length === 0
      ? `<p class="progress-line">None yet — the dark is waiting.</p>`
      : `<ul class="conquered-list">${conqueredNames.map((n) => `<li>${escapeHtml(n)}</li>`).join("")}</ul>`}
    <h3>Lit territory</h3>
    <p class="progress-line">${
      progress.litCounties.length === 0
        ? "No counties lit yet."
        : progress.litCounties.map((k) => escapeHtml(countyLabel(k))).join(" · ")
    }</p>
    <p class="progress-line">${escapeHtml(activeMarkerSet().name)}: ${progress.conquered.length}/${activeMarkers().length} markers.</p>
  </div>
  <div class="panel">
    <h2>Reward-card shelf</h2>
    ${progress.cards.length === 0
      ? `<p class="progress-line">Finish a quest chain to earn a card — each one is
        built from the exact markers you cleared, so no two players' cards match.</p>`
      : `<div class="card-shelf">${progress.cards.map(cardHtml).join("")}</div>`}
  </div>
  <div class="btn-row">
    <button class="btn btn--danger" id="coll-reset">Reset all progress</button>
  </div>`;

  wireTopnav(root, go);
  root.querySelector("#coll-reset")!.addEventListener("click", () => {
    if (window.confirm("Burn it all down? Every conquest, quest, and card will be lost.")) {
      onReset();
    }
  });
}

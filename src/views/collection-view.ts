/**
 * Collection screen: conquest stats and the shelf of unique reward cards
 * earned from finished quests. No per-marker or per-county lists — at
 * serious play those would run to hundreds of entries; the stat grid
 * carries the counts.
 */
import { cardHtml } from "../cards.js";
import { activeMarkers, activeMarkerSet } from "../marker-sets.js";
import type { GameProgress } from "../types.js";
import { escapeHtml, topnavHtml, wireTopnav } from "./common.js";

export function mountCollection(
  root: HTMLElement,
  progress: GameProgress,
  go: (r: "map" | "collection") => void,
  onReset: () => void,
): void {
  const questsDone = progress.quests.filter((q) => q.completedAt).length;

  root.innerHTML = `<div class="collection-head">
    <div>
      <h2>Collection</h2>
      <p class="progress-line">${escapeHtml(activeMarkerSet().name)}: ${progress.conquered.length}/${activeMarkers().length} markers.</p>
    </div>
    ${topnavHtml("collection")}
  </div>
  <div class="panel">
    <div class="stat-grid">
      <div class="stat"><b>${progress.conquered.length}</b><span>markers</span></div>
      <div class="stat"><b>${progress.litCounties.length}</b><span>counties lit</span></div>
      <div class="stat"><b>${progress.litStates.length}</b><span>states lit</span></div>
      <div class="stat"><b>${questsDone}</b><span>quests done</span></div>
      <div class="stat"><b>${progress.streakCurrent}</b><span>streak</span></div>
      <div class="stat"><b>${progress.streakBest}</b><span>best streak</span></div>
    </div>
  </div>
  <div class="panel">
    <h2>Reward-card shelf</h2>
    ${progress.cards.length === 0
      ? `<p class="progress-line">Finish a quest chain to earn a card.</p>`
      : `<div class="card-shelf">${progress.cards.map((c) => cardHtml(c)).join("")}</div>`}
  </div>
  <div class="btn-row collection-footer">
    <button class="btn btn--danger" id="coll-reset">Reset all progress</button>
  </div>`;

  wireTopnav(root, go);
  root.querySelector("#coll-reset")!.addEventListener("click", () => {
    if (window.confirm("Burn it all down? Every conquest, quest, and card will be lost.")) {
      onReset();
    }
  });
}

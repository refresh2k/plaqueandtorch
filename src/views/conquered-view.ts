/**
 * Conquered screen: applies the conquer (reveal, rumors, county light),
 * checks quest completion (bonus reveal + reward card), saves, and shows
 * the territory update.
 */
import { mintRewardCard } from "../cards.js";
import {
  applyQuestBonus,
  conquerMarker,
  visibleMarkers,
} from "../fog.js";
import { groupQuestsVisibleOnly, mergeQuests, questProgress } from "../quests.js";
import { getMarker } from "../markers.js";
import { activeMarkers } from "../marker-sets.js";
import type { GameProgress, Marker, Quest } from "../types.js";
import { escapeHtml, formatProgress } from "./common.js";
import { desktopShellHtml, isDesktopViewport } from "./desktop.js";

export interface ConquerResult {
  progress: GameProgress;
  newlyVisible: number;
  completedQuests: Quest[];
  litCountyNow: boolean;
}

export function applyConquer(
  progress: GameProgress,
  marker: Marker,
): ConquerResult {
  const setMarkers = activeMarkers();
  const before = new Set(visibleMarkers(setMarkers, progress).map((m) => m.id));
  const countiesBefore = progress.litCounties.length;
  let next = conquerMarker(progress, marker, setMarkers);
  // Refresh quests from the new visible set, then check completion.
  // Cached uncompleted cloud chains ride along so a cloud chain can
  // complete (completed ones are preserved by mergeQuests itself).
  const visible = visibleMarkers(setMarkers, next);
  const cachedCloud = next.quests.filter(
    (q) => q.origin === "cloud" && !q.completedAt,
  );
  const quests = mergeQuests(next.quests, [
    ...groupQuestsVisibleOnly(visible),
    ...cachedCloud,
  ]);
  const completedQuests: Quest[] = [];
  const stamped = quests.map((q) => {
    if (!q.completedAt && questProgress(q, next.conquered).complete) {
      const done: Quest = { ...q, completedAt: Date.now() };
      completedQuests.push(done);
      next = applyQuestBonus(next, q.markerIds, q.id, getMarker);
      return done;
    }
    return q;
  });
  next = { ...next, quests: stamped };
  for (const q of completedQuests) {
    if (!next.cards.some((c) => c.questId === q.id)) {
      next = { ...next, cards: [...next.cards, mintRewardCard(q, getMarker)] };
    }
  }
  const after = new Set(visibleMarkers(setMarkers, next).map((m) => m.id));
  let newlyVisible = 0;
  for (const id of after) if (!before.has(id)) newlyVisible++;
  return {
    progress: next,
    newlyVisible,
    completedQuests,
    litCountyNow: next.litCounties.length > countiesBefore,
  };
}

export function mountConquered(
  root: HTMLElement,
  marker: Marker,
  result: ConquerResult,
  go: (r: "map" | "collection") => void,
): void {
  const { progress, newlyVisible, completedQuests, litCountyNow } = result;
  const lastCounty = progress.litCounties[progress.litCounties.length - 1] ?? "";
  const [cState, cCounty] = lastCounty.split("||");
  // Desktop (≥1024px): the conquest hero holds the stage while the rail
  // carries the result detail and next actions full-height. Mobile markup
  // below is untouched.
  if (isDesktopViewport()) {
    root.classList.add("view-dt");
    const questNotes = completedQuests.map((q) => `<p>⛓ <b>Quest complete: ${escapeHtml(q.name)}</b> —
      a reward card waits on your shelf, and more map opens.</p>`).join("");
    root.innerHTML = desktopShellHtml(
      `<div class="conquer-hero">
        <div class="big">🔥</div>
        <h2>Conquered: ${escapeHtml(marker.title)}</h2>
        <p>Territory lit around ${escapeHtml(marker.location)}.</p>
      </div>`,
      `<div class="rail-head">
        <h2>The torch stays lit</h2>
        <p class="progress-line">${formatProgress(progress, activeMarkers().length)}</p>
      </div>
      <div class="rail-fill">
        <p>${newlyVisible} new marker${newlyVisible === 1 ? "" : "s"} emerged from the dark.</p>
        ${litCountyNow ? `<p><b>A county lights up:</b> ${escapeHtml(cCounty ?? "")}, ${escapeHtml(cState ?? "")}!</p>` : ""}
        ${questNotes}
      </div>
      <div class="btn-row rail-actions" style="justify-content:center">
        <button class="btn" id="cq-map">Back to the map</button>
        <button class="btn btn--ghost" id="cq-coll">Collection</button>
      </div>`,
      "dt-conquered",
    );
  } else {
  root.innerHTML = `<div class="panel conquer-flash">
    <div class="big">🔥</div>
    <h2>Conquered: ${escapeHtml(marker.title)}</h2>
    <p>Territory lit around ${escapeHtml(marker.location)}.
      ${newlyVisible} new marker${newlyVisible === 1 ? "" : "s"} emerged from the dark.</p>
    ${litCountyNow ? `<p><b>A county lights up:</b> ${escapeHtml(cCounty ?? "")}, ${escapeHtml(cState ?? "")}!</p>` : ""}
    ${completedQuests.map((q) => `<p>⛓ <b>Quest complete: ${escapeHtml(q.name)}</b> —
      a reward card waits on your shelf, and more map opens.</p>`).join("")}
    <p class="progress-line">${formatProgress(progress, activeMarkers().length)}</p>
    <div class="btn-row" style="justify-content:center">
      <button class="btn" id="cq-map">Back to the map</button>
      <button class="btn btn--ghost" id="cq-coll">Collection</button>
    </div>
  </div>`;
  }
  root.querySelector("#cq-map")!.addEventListener("click", () => go("map"));
  root.querySelector("#cq-coll")!.addEventListener("click", () => go("collection"));
}

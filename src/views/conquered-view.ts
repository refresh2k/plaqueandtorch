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
  // A chain the player was chasing can vanish from the fresh grouping on
  // the very conquer that finishes it (newly lit markers reshuffle the
  // era/theme groups and rename them) — it still counts as complete,
  // under the name the player saw.
  const candidates = [...quests];
  for (const q of next.quests) {
    if (
      !q.completedAt &&
      !candidates.some((c) => c.id === q.id) &&
      questProgress(q, next.conquered).complete
    ) {
      candidates.push(q);
    }
  }
  const completedQuests: Quest[] = [];
  const stamped = candidates.map((q) => {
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

/**
 * One finished chain's callout: the chain's own name on its own line, so
 * the banner always shows which quest was completed. Shared by the mobile
 * panel and the desktop rail.
 */
export function questDoneHtml(q: Quest): string {
  return `<div class="quest-done">
    <p class="quest-done-kicker">★ Quest chain complete</p>
    <p class="quest-done-name">${escapeHtml(q.name)}</p>
    <p class="progress-line">${escapeHtml(q.theme)} · ${q.markerIds.length} markers · a reward card waits on your shelf, and more map opens.</p>
  </div>`;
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
    const questNotes = completedQuests.map(questDoneHtml).join("");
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
    ${completedQuests.map(questDoneHtml).join("")}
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

/**
 * Reward cards: procedural rendering + shelf tonight, image gen tomorrow.
 * Each card is built from the specific markers that player cleared (names,
 * era, theme, story beats), so no two players' cards match. Tomorrow,
 * generateCardImageInCloud fills imageUrl and the shelf prefers the art.
 */
import { hashString } from "./geo.js";
import { questDominantEra, storyBeats } from "./quests.js";
import type { Marker, Quest, RewardCard } from "./types.js";

export function mintRewardCard(
  quest: Quest,
  lookup: (id: string) => Marker | undefined,
): RewardCard {
  const markerNames = quest.markerIds.map(
    (id) => lookup(id)?.title ?? id,
  );
  return {
    id: `card-${quest.id}`,
    questId: quest.id,
    questName: quest.name,
    theme: quest.theme,
    era: questDominantEra(quest, lookup),
    markerNames,
    storyBeats: storyBeats(quest, lookup),
    earnedAt: Date.now(),
    imageUrl: null,
  };
}

/** Deterministic accent hue per card so each shelf looks distinct. */
export function cardHue(card: RewardCard): number {
  return hashString(card.id) % 360;
}

export function cardHtml(card: RewardCard): string {
  const hue = cardHue(card);
  const names = card.markerNames
    .map((n) => `<li>${escapeHtml(n)}</li>`)
    .join("");
  const beats = card.storyBeats
    .map((b) => `<p class="card-beat">${escapeHtml(b)}</p>`)
    .join("");
  const art = card.imageUrl
    ? `<img class="card-art" src="${escapeHtml(card.imageUrl)}" alt="Generated art for ${escapeHtml(card.questName)}" />`
    : `<div class="card-art card-art--procedural" style="--card-hue:${hue}" aria-hidden="true">
         <span class="card-art-emblem">❖</span>
       </div>`;
  return `<article class="reward-card" style="--card-hue:${hue}">
    ${art}
    <h4>${escapeHtml(card.questName)}</h4>
    <p class="card-theme">${escapeHtml(card.theme)} · ${card.markerNames.length} markers</p>
    <ul class="card-markers">${names}</ul>
    ${beats}
    <p class="card-date">Earned ${new Date(card.earnedAt).toLocaleDateString()}</p>
  </article>`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Reward cards: each card is built from the specific markers cleared for
 * its quest (names, era, theme, story beats). Catalog quests share one
 * canonical image that lives with the game; regional quests without one
 * get custom art generated at quest time, saved on the card, and reused.
 * Art resolution (saved imageUrl, then canonical, then generated-or-
 * placeholder) lives in card-art; the shelf just renders what it resolves.
 */
import {
  type CardArtManifest,
  placeholderArtUrl,
  resolveCardArt,
} from "./card-art.js";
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

export function cardHtml(card: RewardCard, manifest?: CardArtManifest): string {
  const hue = cardHue(card);
  const names = card.markerNames
    .map((n) => `<li>${escapeHtml(n)}</li>`)
    .join("");
  const beats = card.storyBeats
    .map((b) => `<p class="card-beat">${escapeHtml(b)}</p>`)
    .join("");
  const artUrl = resolveCardArt(card, manifest);
  const art = artUrl
    ? `<img class="card-art" src="${escapeHtml(artUrl)}" alt="Artwork for ${escapeHtml(card.questName)}" />`
    : `<div class="card-art card-art--procedural" style="--card-hue:${hue}" aria-hidden="true">
         <img class="card-art-photo" src="${escapeHtml(placeholderArtUrl())}" alt="" loading="lazy" onerror="this.remove()" />
       </div>`;
  return `<details class="reward-card" style="--card-hue:${hue}">
    <summary class="card-summary">
      ${art}
      <h4>${escapeHtml(card.questName)}</h4>
      <ul class="card-markers">${names}</ul>
      <span class="card-toggle"><span class="when-closed">Show story ▸</span><span class="when-open">Hide story ▾</span></span>
    </summary>
    <div class="card-details">
      <p class="card-theme">${escapeHtml(card.theme)}</p>
      ${beats}
      <p class="card-date">Earned ${new Date(card.earnedAt).toLocaleDateString()}</p>
    </div>
  </details>`;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

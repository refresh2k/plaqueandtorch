/**
 * Reward-card art: ONE canonical image per quest, generated once at build
 * time (scripts/pregenerate-card-art.mjs) and shared by every player who
 * completes that quest. The manifest (public/card-art/manifest.json, quest
 * id -> file name) ships with the game and is bundled here, so the shelf
 * resolves art synchronously with zero play-time generation.
 *
 * Lookup order for a card: the card's saved imageUrl first (early
 * per-player art stays with its owner), then the canonical manifest art
 * for its quest, then the procedural placeholder. The game makes NO
 * image-generation calls at runtime.
 *
 * buildCardImagePrompt is the prompt the batch replicates (pinned by the
 * script's startup assertion) — kept so the template has one home.
 */

import cardArtManifest from "../public/card-art/manifest.json";
import { ERA_LABELS } from "./era.js";
import type { RewardCard } from "./types.js";

/**
 * Docs-current image model (Nano Banana 2.1, AI Logic image-gen docs,
 * Nov 20 2026). Build-time only: the batch reads this value out of the
 * source. Requires a Blaze-backed project at batch time.
 */
export const CARD_IMAGE_MODEL = "gemini-nano-banana-2.1";

/** Quest id -> file name under public/card-art/. */
export type CardArtManifest = Record<string, string>;

const bundledManifest: CardArtManifest =
  (cardArtManifest ?? {}) as CardArtManifest;

function cardArtBase(): string {
  const base = import.meta.env.BASE_URL ?? "/";
  return base.endsWith("/") ? base : `${base}/`;
}

/** Build the image prompt from the cleared markers. Pure. */
export function buildCardImagePrompt(card: RewardCard): string {
  const era = ERA_LABELS[card.era] ?? card.era;
  const sites = card.markerNames.slice(0, 5).join("; ");
  const beats = card.storyBeats
    .slice(0, 5)
    .map((b) => b.slice(0, 140))
    .join(" ");
  return (
    `Painterly storybook illustration for a historical-quest reward card ` +
    `titled "${card.questName}" (${card.theme}; ${era} America). ` +
    `It should evoke these real places: ${sites}. ` +
    `Story threads: ${beats} ` +
    `Torch-lit, warm golds and deep blues, no words, no letters, no watermark.`
  );
}

/** Canonical art file for a quest id, or null when it has none. Pure. */
export function canonicalArtFile(
  questId: string,
  manifest: CardArtManifest = bundledManifest,
): string | null {
  const file = manifest[questId];
  return typeof file === "string" && file.length > 0 ? file : null;
}

/** Playback URL for a quest's canonical art, or null. Pure. */
export function canonicalArtUrl(
  questId: string,
  manifest: CardArtManifest = bundledManifest,
): string | null {
  const file = canonicalArtFile(questId, manifest);
  return file ? `${cardArtBase()}card-art/${file}` : null;
}

/**
 * The art a reward card shows: its saved imageUrl first, then the
 * canonical manifest art for its quest, else null (procedural card).
 * Pure — the manifest param exists for tests; callers use the bundle.
 */
export function resolveCardArt(
  card: RewardCard,
  manifest: CardArtManifest = bundledManifest,
): string | null {
  if (card.imageUrl) return card.imageUrl;
  return canonicalArtUrl(card.questId, manifest);
}

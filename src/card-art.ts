/**
 * Reward-card art: the 18 full-map catalog quests ship ONE canonical image
 * each (scripts/pregenerate-card-art.mjs, shared by every player), while
 * REGIONAL quests — grouped at runtime from the markers visible to the
 * player — get custom art generated at quest time, saved on the card, and
 * reused on every later view. Run X5 restores the pre-X runtime path
 * (without its one-image-per-player cap).
 *
 * Lookup order for a card: the card's saved imageUrl first (per-player
 * generated art stays with its owner), then the canonical manifest art
 * for its quest, then runtime generation, then the placeholder
 * image. Triggers (fire-and-forget, in main.ts): quest completion
 * mints a card and starts generation for THAT quest when it has no saved
 * and no manifest art; the shelf retries an already-earned art-less card
 * on view. Every art-less quest card gets its own attempt — no cap.
 *
 * Generation runs on the game's own live project through the shared
 * Firebase AI handle in quota-app.ts (Run Y point-back). Any failure
 * (billing, quota 429, network, empty image) stays silent: the
 * placeholder stands, the attempt time is recorded, and that quest
 * stays quiet for a backoff period — gameplay never blocks, no error
 * ever surfaces, and nothing retries in a tight loop.
 *
 * buildCardImagePrompt is the prompt the batch replicates (pinned by the
 * script's startup assertion) — kept so the template has one home.
 */

import { getGenerativeModel, ResponseModality } from "firebase/ai";
import cardArtManifest from "../public/card-art/manifest.json";
import { ERA_LABELS } from "./era.js";
import { getQuotaAI, isQuotaConfigured } from "./quota-app.js";
import type { GameProgress, RewardCard } from "./types.js";

/**
 * Docs-current image model (Nano Banana 2.1, AI Logic image-gen docs,
 * Nov 20 2026). Play-time custom art AND the batch share this value
 * (the script reads it out of the source). Requires a Blaze-backed
 * project — on the Spark free tier image quota is zero, so live
 * generation fails soft into the quiet period until billing lands.
 */
export const CARD_IMAGE_MODEL = "gemini-nano-banana-2.1";

/** Base quiet period after a failed generation (ms). */
export const ART_RETRY_QUIET_MS = 5 * 60 * 1000;

/** Cap for the repeated-failure backoff (ms). */
export const ART_RETRY_QUIET_MAX_MS = 4 * 60 * 60 * 1000;

/** Quest id -> file name under public/card-art/. */
export type CardArtManifest = Record<string, string>;

/**
 * Generic historical-marker image shown for art-less cards (no saved
 * art, no canonical painting, generation unavailable or still pending).
 * A static asset, NOT a quest painting — never add it to manifest.json.
 */
export const PLACEHOLDER_ART_FILE = "placeholder.jpg";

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

/** Playback URL for the generic placeholder image. Pure. */
export function placeholderArtUrl(): string {
  return `${cardArtBase()}card-art/${PLACEHOLDER_ART_FILE}`;
}

/**
 * The art a reward card shows: its saved imageUrl first, then the
 * canonical manifest art for its quest, else null (placeholder image
 * while runtime generation is pending, quiet, or unavailable).
 * Pure — the manifest param exists for tests; callers use the bundle.
 */
export function resolveCardArt(
  card: RewardCard,
  manifest: CardArtManifest = bundledManifest,
): string | null {
  if (card.imageUrl) return card.imageUrl;
  return canonicalArtUrl(card.questId, manifest);
}

/**
 * True when a card has no art anywhere yet — nothing saved and no
 * canonical manifest entry — so runtime generation owns it. Pure.
 */
export function cardNeedsArt(
  card: RewardCard,
  manifest: CardArtManifest = bundledManifest,
): boolean {
  return !card.imageUrl && canonicalArtFile(card.questId, manifest) === null;
}

/**
 * Every card still needing generated art, in shelf order. No cap: each
 * art-less quest card gets its own generation attempt. Pure.
 */
export function cardsNeedingArt(
  cards: RewardCard[],
  manifest: CardArtManifest = bundledManifest,
): RewardCard[] {
  return cards.filter((c) => cardNeedsArt(c, manifest));
}

/**
 * Generate the card's art as a data URL on the live project. Throws on
 * any failure (unconfigured AI, billing/quota errors, empty image) —
 * the caller catches and the placeholder image stands without art.
 */
export async function generateCardArt(card: RewardCard): Promise<string> {
  const { ai } = getQuotaAI();
  const model = getGenerativeModel(ai, {
    model: CARD_IMAGE_MODEL,
    generationConfig: {
      responseModalities: [ResponseModality.IMAGE],
    },
  });
  const result = await model.generateContent(buildCardImagePrompt(card));
  const parts = result.response.inlineDataParts() ?? [];
  const image = parts.find((p) =>
    p.inlineData?.mimeType.startsWith("image/"),
  );
  if (!image?.inlineData) {
    throw new Error("Image response carried no image.");
  }
  return `data:${image.inlineData.mimeType};base64,${image.inlineData.data}`;
}

/** Per-quest failure record: consecutive failures + last attempt time. */
interface ArtFailure {
  failures: number;
  lastFailureMs: number;
}

const artInFlight = new Set<string>();
const artFailures = new Map<string, ArtFailure>();

/**
 * Quiet period for a quest after `failures` consecutive failures:
 * five minutes, doubling each time, capped at four hours. Pure.
 */
export function quietMsForFailures(failures: number): number {
  if (failures < 1) return 0;
  return Math.min(
    ART_RETRY_QUIET_MS * 2 ** (failures - 1),
    ART_RETRY_QUIET_MAX_MS,
  );
}

/** True while a quest's failure quiet period has not elapsed. Pure. */
export function isArtQuiet(
  questId: string,
  nowMs: number = Date.now(),
): boolean {
  const record = artFailures.get(questId);
  if (!record) return false;
  return nowMs - record.lastFailureMs < quietMsForFailures(record.failures);
}

/** Test-only reset for the in-flight set and failure records. */
export function __resetCardArtRuntimeForTest(): void {
  artInFlight.clear();
  artFailures.clear();
}

/**
 * Generate art for ONE quest's card and save it onto the card (imageUrl
 * data URL, persisted through `save`), so the art is generated once
 * per quest per player and reused on every later view. No-ops when
 * the quest has no card, the card already has saved or manifest art,
 * a flight for the quest is already running, its quiet period has not
 * elapsed, or AI is unconfigured. Reads fresh progress at completion
 * time so a run finished mid-flight is never clobbered. Never throws:
 * on failure the placeholder stands and the quest goes quiet (five
 * minutes, doubling per consecutive failure). The `generate`, `nowMs`,
 * and `manifest` params exist for tests.
 */
export async function generateQuestCardArt(
  questId: string,
  getProgress: () => GameProgress,
  save: (p: GameProgress) => Promise<void>,
  generate: (card: RewardCard) => Promise<string> = generateCardArt,
  nowMs: number = Date.now(),
  manifest: CardArtManifest = bundledManifest,
): Promise<void> {
  const candidate = getProgress().cards.find((c) => c.questId === questId);
  if (!candidate || !cardNeedsArt(candidate, manifest)) return;
  if (artInFlight.has(questId)) return;
  if (isArtQuiet(questId, nowMs)) return;
  if (!isQuotaConfigured()) return;
  artInFlight.add(questId);
  try {
    const url = await generate(candidate);
    artFailures.delete(questId);
    const current = getProgress();
    const target = current.cards.find((c) => c.questId === questId);
    if (!target || !cardNeedsArt(target, manifest)) return;
    await save({
      ...current,
      cards: current.cards.map((c) =>
        c.questId === questId ? { ...c, imageUrl: url } : c,
      ),
    });
  } catch {
    // Art failed (billing, quota, network): the placeholder image stands,
    // and this quest stays quiet for a while (see above) so a
    // billing-blocked project is not hammered. Other quests are
    // unaffected — one quest's failure never blocks another's attempt.
    const prior = artFailures.get(questId)?.failures ?? 0;
    artFailures.set(questId, { failures: prior + 1, lastFailureMs: nowMs });
  } finally {
    artInFlight.delete(questId);
  }
}

/**
 * Shelf-view retry: attempt the first art-less card whose quiet period
 * has elapsed (one flight per call; later visits work through the
 * queue). Never throws. The `generate`, `nowMs`, and `manifest` params
 * exist for tests.
 */
export async function generateMissingCardArt(
  getProgress: () => GameProgress,
  save: (p: GameProgress) => Promise<void>,
  generate: (card: RewardCard) => Promise<string> = generateCardArt,
  nowMs: number = Date.now(),
  manifest: CardArtManifest = bundledManifest,
): Promise<void> {
  const candidate = cardsNeedingArt(getProgress().cards, manifest).find(
    (c) => !artInFlight.has(c.questId) && !isArtQuiet(c.questId, nowMs),
  );
  if (!candidate) return;
  await generateQuestCardArt(
    candidate.questId,
    getProgress,
    save,
    generate,
    nowMs,
    manifest,
  );
}

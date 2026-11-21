/**
 * Reward-card art: one generated image per finished quest chain, unique
 * to the player's run. The prompt is built from the exact markers that
 * player cleared (names, era, theme, story beats), so no two players'
 * cards match. Generated once, cached on the card (`imageUrl`), shown
 * on the Collection shelf — generation never gates gameplay.
 *
 * Quota-window rule: ONE image total. `firstCardNeedingArt` returns a
 * candidate only while no card carries art yet.
 */

import { getGenerativeModel, ResponseModality } from "firebase/ai";
import { ERA_LABELS } from "./era.js";
import { getQuotaAI, isQuotaConfigured } from "./quota-app.js";
import type { GameProgress, RewardCard } from "./types.js";

/**
 * Docs-current image model (Nano Banana 2.1, AI Logic image-gen docs,
 * Nov 20 2026). Requires a Blaze-backed project — the quota Sprint
 * covers this window; the point-back doc covers afterwards.
 */
export const CARD_IMAGE_MODEL = "gemini-nano-banana-2.1";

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

/**
 * Generate the card's art as a data URL. Throws on any failure
 * (unconfigured quota app, billing/quota errors, empty image) — the
 * caller catches and the procedural card stands without art.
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

/**
 * The one card that may receive generated art: the first art-less
 * card, and only while NO card has art yet (the one-image cap). Pure.
 */
export function firstCardNeedingArt(cards: RewardCard[]): RewardCard | null {
  if (cards.some((c) => c.imageUrl)) return null;
  return cards.find((c) => !c.imageUrl) ?? null;
}

let artInFlight = false;
let lastArtFailureMs = 0;
/** Quiet period after a failed generation (ms). */
const ART_RETRY_QUIET_MS = 5 * 60 * 1000;

/**
 * Generate art for the first art-less card and save it onto the card.
 * Reads fresh progress at completion time so a run finished mid-flight
 * is never clobbered. Never throws: art is a bonus, the card stands
 * without it. After a failure, retries stay quiet for five minutes so
 * a billing-blocked project is not hammered. The `generate` param and
 * `nowMs` exist for tests.
 */
export async function generateFirstCardArt(
  getProgress: () => GameProgress,
  save: (p: GameProgress) => Promise<void>,
  generate: (card: RewardCard) => Promise<string> = generateCardArt,
  nowMs: number = Date.now(),
): Promise<void> {
  if (artInFlight) return;
  if (nowMs - lastArtFailureMs < ART_RETRY_QUIET_MS) return;
  const candidate = firstCardNeedingArt(getProgress().cards);
  if (!candidate) return;
  if (!isQuotaConfigured()) return;
  artInFlight = true;
  try {
    const url = await generate(candidate);
    lastArtFailureMs = 0;
    const current = getProgress();
    if (current.cards.some((c) => c.imageUrl)) return;
    if (!current.cards.some((c) => c.id === candidate.id)) return;
    await save({
      ...current,
      cards: current.cards.map((c) =>
        c.id === candidate.id ? { ...c, imageUrl: url } : c,
      ),
    });
  } catch {
    // Art failed (billing, quota, network): the procedural card stands,
    // and retries stay quiet for a while (see above).
    lastArtFailureMs = Date.now();
  } finally {
    artInFlight = false;
  }
}

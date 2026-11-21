/**
 * Firebase AI Logic call sites on the Sprint 2 quota project.
 *
 * Every function runs against the second FirebaseApp in `quota-app.ts`
 * ("quota", project `fbailogic26vrt-3073`) — hosting and everything else
 * stay on `plaque-and-torch`. Without quota configuration each function
 * throws `CloudNotReadyError` and the game runs on-device; with it, real
 * bodies serve TTS narration, card art, quest linking, the Maps
 * grounding test, and the cloud quiz fallback. Callers always degrade:
 * no cloud failure ever blocks gameplay.
 */
import { getGenerativeModel } from "firebase/ai";
import type { Marker, Quest, QuizQuestion, RewardCard } from "./types.js";
import { generateCardArt } from "./card-art.js";
import { linkCloudQuests, QUEST_LINK_MODEL } from "./cloud-quests.js";
import { getQuotaAI, isQuotaConfigured } from "./quota-app.js";
import { parseNanoQuiz } from "./quiz.js";
import { synthesizeStoryAudio } from "./storyteller.js";

export class CloudNotReadyError extends Error {
  constructor(job: string) {
    super(
      `${job} needs the Sprint 2 quota project (quota-firebase-config.json ` +
        `+ VITE_QUOTA_APPCHECK_SITE_KEY). The game runs on-device without it.`,
    );
    this.name = "CloudNotReadyError";
  }
}

function ready(job: string): void {
  if (!isQuotaConfigured()) throw new CloudNotReadyError(job);
}

/** Flash + Search/URL grounding reads VISIBLE markers, clusters quests. */
export async function linkQuestsInCloud(visible: Marker[]): Promise<Quest[]> {
  ready("Cloud quest linking");
  return linkCloudQuests(visible);
}

const CLOUD_QUIZ_PROMPT = (title: string, inscription: string): string =>
  `Write exactly 2 multiple-choice quiz questions about this historical marker. ` +
  `Reply with ONLY a JSON array, no other text: ` +
  `[{"q":"...","options":["A","B","C","D"],"answer":0}] where answer is the correct option index 0-3.\n` +
  `Title: ${title}\nInscription: ${inscription.slice(0, 2000)}`;

/**
 * Cloud Flash fallback for quiz/story when Nano is absent. Implemented
 * and tested, but NOT wired into `generateQuiz` — quiz logic is frozen
 * for this run (see QUOTA-POINTBACK.md for the one-line hookup).
 */
export async function generateQuizInCloud(
  marker: Marker,
): Promise<QuizQuestion[]> {
  ready("Cloud quiz fallback");
  const { ai } = getQuotaAI();
  const model = getGenerativeModel(ai, { model: QUEST_LINK_MODEL });
  const result = await model.generateContent(
    CLOUD_QUIZ_PROMPT(marker.title, marker.inscription),
  );
  const parsed = parseNanoQuiz(result.response.text());
  if (!parsed) throw new Error("Cloud quiz reply was unusable.");
  return [...parsed];
}

/** Gemini TTS narration in the storyteller voice (WAV bytes). */
export async function synthesizeNarrationInCloud(
  script: string,
): Promise<ArrayBuffer> {
  ready("Gemini TTS");
  const audio = await synthesizeStoryAudio(script);
  return audio.slice().buffer as ArrayBuffer;
}

/** Reward-card image from the cleared markers' story beats (data URL). */
export async function generateCardImageInCloud(
  card: RewardCard,
): Promise<string> {
  ready("Reward-card image gen");
  return generateCardArt(card);
}

/**
 * Maps-grounding-on-Gemini-3 test (brief routing table: "find markers
 * near a chosen place"). Resolves with the model's answer when the
 * tool works on the Flash 3 path; rejects with the observed backend
 * error when it does not. The game stays on its offline map either way.
 */
export async function testMapsGrounding(): Promise<string> {
  ready("Maps grounding test");
  const { ai } = getQuotaAI();
  const model = getGenerativeModel(ai, {
    model: QUEST_LINK_MODEL,
    tools: [{ googleMaps: {} }],
  });
  const result = await model.generateContent(
    `What historical markers or monuments stand near Lafayette, Louisiana? ` +
      `Name two or three with their locations.`,
  );
  const text = result.response.text().trim();
  if (!text) throw new Error("Maps grounding reply was empty.");
  return text;
}

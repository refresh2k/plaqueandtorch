/**
 * Firebase AI Logic call sites on the game's own project.
 *
 * Run Y point-back: every function runs against the second FirebaseApp
 * in `quota-app.ts` (project `plaque-and-torch`, no App Check). Without
 * live configuration each function throws `CloudNotReadyError` and the
 * game runs on-device; with it, real bodies serve quest linking, the
 * Maps grounding test, and the cloud quiz fallback. Callers always
 * degrade: no cloud failure ever blocks gameplay. (Narration is NOT a
 * cloud call site: every marker plays its pre-generated file from
 * `public/narration/` with a Web Speech fallback. Card art for the 18
 * catalog quests ships in `public/card-art/`; regional quests without
 * manifest art generate custom art at quest time through `card-art.ts`,
 * on this same live AI handle — see that module.)
 */
import { getGenerativeModel } from "firebase/ai";
import type { Marker, Quest, QuizQuestion } from "./types.js";
import { linkCloudQuests, QUEST_LINK_MODEL } from "./cloud-quests.js";
import { getQuotaAI, isQuotaConfigured } from "./quota-app.js";
import {
  parseNanoQuiz,
  quizVariationDirective,
  type LocalQuizOptions,
} from "./quiz.js";

export class CloudNotReadyError extends Error {
  constructor(job: string) {
    super(
      `${job} needs the live plaque-and-torch Firebase config ` +
        `(VITE_FIREBASE_* env). The game runs on-device without it.`,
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

export const CLOUD_QUIZ_PROMPT = (
  title: string,
  inscription: string,
  opts: LocalQuizOptions = {},
): string =>
  `Write exactly 2 multiple-choice quiz questions about this historical marker. ` +
  `Reply with ONLY a JSON array, no other text: ` +
  `[{"q":"...","options":["A","B","C","D"],"answer":0}] where answer is the correct option index 0-3.\n` +
  `Title: ${title}\nInscription: ${inscription.slice(0, 2000)}` +
  quizVariationDirective(opts);

/**
 * Cloud Flash fallback for the quiz when Nano is absent or unusable.
 * Wired into `generateQuiz` (Run Y) between Nano and the local
 * generator; throws on transport errors and unusable replies so the
 * caller falls through to the local generator. The attempt + salt ride
 * in the prompt (same directive as the Nano tier): without them the
 * cloud returns its canonical questions for the inscription on every
 * attempt, and no retry ever varies.
 */
export async function generateQuizInCloud(
  marker: Marker,
  opts: LocalQuizOptions = {},
): Promise<QuizQuestion[]> {
  ready("Cloud quiz fallback");
  const { ai } = getQuotaAI();
  const model = getGenerativeModel(ai, { model: QUEST_LINK_MODEL });
  const result = await model.generateContent(
    CLOUD_QUIZ_PROMPT(marker.title, marker.inscription, opts),
  );
  const parsed = parseNanoQuiz(result.response.text());
  if (!parsed) throw new Error("Cloud quiz reply was unusable.");
  return [...parsed];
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

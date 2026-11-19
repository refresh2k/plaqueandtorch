/**
 * Firebase AI Logic call sites for TOMORROW (Sprint 2 quota account).
 * Tonight every function reports unavailable and the game runs on-device;
 * tomorrow these get real bodies via the installed Firebase agent skills
 * (firebase-ai-logic-basics) + the project config swap in `.env`.
 * No hand-rolled Firebase wiring — that work goes through the agent tools.
 */
import type { Marker, Quest, QuizQuestion, RewardCard } from "./types.js";
import { isFirebaseConfigured } from "./firebase.js";

export class CloudNotReadyError extends Error {
  constructor(job: string) {
    super(
      `${job} needs the Sprint 2 quota project (lands Thu Nov 19). ` +
        `Fill .env and wire via the Firebase agent skills.`,
    );
    this.name = "CloudNotReadyError";
  }
}

function ready(job: string): void {
  if (!isFirebaseConfigured()) throw new CloudNotReadyError(job);
}

/** Tomorrow: Flash + Search/URL grounding reads VISIBLE markers, clusters quests. */
export async function linkQuestsInCloud(_visible: Marker[]): Promise<Quest[]> {
  ready("Cloud quest linking");
  throw new Error("unreachable");
}

/** Tomorrow: cloud Flash fallback for quiz/story when Nano is absent. */
export async function generateQuizInCloud(_marker: Marker): Promise<QuizQuestion[]> {
  ready("Cloud quiz fallback");
  throw new Error("unreachable");
}

/** Tomorrow: Gemini TTS narration (storyteller voice, not the Brassmaster). */
export async function synthesizeNarrationInCloud(_script: string): Promise<ArrayBuffer> {
  ready("Gemini TTS");
  throw new Error("unreachable");
}

/** Tomorrow: reward-card image from the cleared markers' story beats. */
export async function generateCardImageInCloud(_card: RewardCard): Promise<string> {
  ready("Reward-card image gen");
  throw new Error("unreachable");
}

/** Tomorrow: test Maps grounding on Gemini 3 before building on it. */
export async function testMapsGrounding(): Promise<string> {
  ready("Maps grounding test");
  throw new Error("unreachable");
}

/**
 * Story scripts: ~75–100 word narration condensed from the inscription.
 * Nano first (single-turn, short output), deterministic local condensation
 * when Nano is absent. Cloud Flash fallback lands with tomorrow's quota.
 */
import { STORY_WORDS_MAX, STORY_WORDS_MIN } from "./game-config.js";
import { askNano } from "./nano.js";
import type { Marker, StoryScript } from "./types.js";

export function stripMarkdown(text: string): string {
  return text
    .replace(/[*_]{1,3}([^*_]+)[*_]{1,3}/g, "$1")
    .replace(/^#+\s+/gm, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export function wordCount(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

/**
 * Deterministic local condensation: lead with the title, then whole
 * sentences until the word budget fills. Never exceeds STORY_WORDS_MAX
 * (over-long sentences are cut at the word boundary); short or missing
 * inscriptions yield shorter scripts, honestly labeled.
 */
export function condenseLocally(marker: Marker): string {
  const budget = STORY_WORDS_MAX;
  let clean = stripMarkdown(marker.inscription);
  if (!clean) {
    clean = `${stripMarkdown(marker.location)}, ${marker.state}.`;
  }
  let script = stripMarkdown(marker.title) + ".";
  for (const s of sentences(clean)) {
    const candidate = `${script} ${s}`;
    if (wordCount(candidate) > budget) break;
    script = candidate;
    if (wordCount(script) >= STORY_WORDS_MIN) break;
  }
  const words = script.split(/\s+/);
  if (words.length > budget) {
    script = words.slice(0, budget).join(" ");
  }
  return script;
}

const STORY_PROMPT = (title: string, inscription: string): string =>
  `Retell this historical marker inscription as a spoken narration script of 75 to 100 words. ` +
  `Keep the real facts, names, and dates. Plain sentences, no preamble, no bullet points.\n` +
  `Title: ${title}\nInscription: ${inscription.slice(0, 2000)}`;

export function validStoryLength(text: string): boolean {
  const n = wordCount(text);
  return n >= 40 && n <= 140;
}

export async function writeStory(marker: Marker): Promise<StoryScript> {
  try {
    const raw = await askNano(
      STORY_PROMPT(marker.title, stripMarkdown(marker.inscription)),
    );
    const text = raw.trim();
    if (wordCount(text) >= 20 && validStoryLength(text)) {
      return {
        text,
        wordCount: wordCount(text),
        source: "on_device",
        modelNote: "Gemini Nano",
      };
    }
  } catch {
    // Fall through to the local condensation.
  }
  const text = condenseLocally(marker);
  return {
    text,
    wordCount: wordCount(text),
    source: "on_device",
    modelNote: "local condensation",
  };
}

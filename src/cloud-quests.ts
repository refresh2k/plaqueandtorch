/**
 * Cloud quest linking: Flash + Search/URL grounding reads the VISIBLE
 * markers' inscriptions and clusters linked ones into ONE themed quest
 * chain with a name and a theme. Runs when new territory lights up,
 * then cached locally — never a live call gating gameplay.
 *
 * The local grouping in `quests.ts` is untouched: cloud chains arrive
 * with `origin: "cloud"` and merge alongside the local ones.
 */

import { getGenerativeModel } from "firebase/ai";
import { hashString } from "./geo.js";
import { getQuotaAI } from "./quota-app.js";
import { QUEST_MAX_MARKERS, QUEST_MIN_MARKERS } from "./quests.js";
import type { Marker, Quest } from "./types.js";

/**
 * Booth-proven Flash text model (billing NOT required per the live AI
 * Logic model docs, Nov 20 2026). Do NOT switch to `gemini-3.8-flash`
 * untested — it 500s on the v1beta AI Logic route (Booth, Nov 2026).
 */
export const QUEST_LINK_MODEL = "gemini-3.5-flash-lite";

/** Cap so one prompt never balloons on a huge visible set. */
const MAX_PROMPT_MARKERS = 24;

/** Build the linking prompt from the visible markers. Pure. */
export function buildQuestLinkPrompt(visible: Marker[]): string {
  const listed = visible.slice(0, MAX_PROMPT_MARKERS).map((m) => {
    const snippet = m.inscription
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 400);
    return (
      `- id: ${m.id}\n  title: ${m.title}\n  place: ${m.location}, ${m.state}` +
      `${m.year ? `\n  year: ${m.year}` : ""}\n  text: ${snippet}\n  source: ${m.source}`
    );
  });
  return (
    `You link roadside historical markers into quest chains for a game. ` +
    `Read these VISIBLE markers (the player has lit this territory) and ` +
    `pick ONE chain of ${QUEST_MIN_MARKERS} to ${QUEST_MAX_MARKERS} markers ` +
    `linked by the same event, people, era, or theme, ordered narratively ` +
    `(chronologically when years exist, else seed order). ` +
    `Use web search to confirm links between markers when unsure; the ` +
    `source URLs carry the full inscriptions.\n\n` +
    `MARKERS:\n${listed.join("\n")}\n\n` +
    `Reply with ONLY a JSON object, no other text: ` +
    `{"name":"...","theme":"...","markerIds":["id1","id2","id3"],"summary":"..."}. ` +
    `Every markerId must come from the list above.`
  );
}

function cleanString(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (!t) return null;
  return t.length > max ? t.slice(0, max) : t;
}

/**
 * Parse + validate the model's quest JSON. Returns the cloud quest or
 * an empty array when unusable (bad JSON, unknown ids, wrong size).
 * Pure. Only ids from `visible` survive — never the dark.
 */
export function parseCloudQuests(raw: string, visible: Marker[]): Quest[] {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return [];
  const known = new Set(visible.map((m) => m.id));
  try {
    const obj = JSON.parse(raw.slice(start, end + 1)) as unknown;
    if (typeof obj !== "object" || obj === null) return [];
    const rec = obj as Record<string, unknown>;
    const name = cleanString(rec.name, 80);
    const theme = cleanString(rec.theme, 40);
    const summary = cleanString(rec.summary, 200);
    if (!name || !theme || !summary) return [];
    if (!Array.isArray(rec.markerIds)) return [];
    const ids: string[] = [];
    for (const id of rec.markerIds) {
      if (typeof id !== "string") return [];
      if (!known.has(id)) return [];
      if (!ids.includes(id)) ids.push(id);
    }
    if (ids.length < QUEST_MIN_MARKERS || ids.length > QUEST_MAX_MARKERS) {
      return [];
    }
    return [
      {
        id: `q-cloud-${hashString([...ids].sort().join(",")).toString(36)}`,
        name,
        theme,
        markerIds: ids,
        summary,
        origin: "cloud",
        completedAt: null,
      },
    ];
  } catch {
    return [];
  }
}

/**
 * Link ONE quest chain from the visible markers in the cloud. Returns
 * the chain, or an empty array when linking is impossible (fewer than
 * 3 visible markers, unusable model output). Throws on transport
 * errors — the caller catches and the local chains stand.
 */
export async function linkCloudQuests(visible: Marker[]): Promise<Quest[]> {
  if (visible.length < QUEST_MIN_MARKERS) return [];
  const { ai } = getQuotaAI();
  const model = getGenerativeModel(ai, {
    model: QUEST_LINK_MODEL,
    tools: [{ googleSearch: {} }, { urlContext: {} }],
  });
  const result = await model.generateContent(buildQuestLinkPrompt(visible));
  return parseCloudQuests(result.response.text(), visible);
}

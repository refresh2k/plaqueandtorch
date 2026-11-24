/**
 * Quest chains: data model + local grouping tonight, cloud linking tomorrow.
 * Generation trigger sees ONLY currently-visible markers — never the dark.
 * Local grouping clusters by era + keyword overlap, ordered chronologically
 * (event year) or narratively (seed order). Cached in IndexedDB via progress.
 */
import { hashString } from "./geo.js";
import { stripMarkdown } from "./story.js";
import type { EraTheme, Marker, Quest } from "./types.js";

export const QUEST_MIN_MARKERS = 3;
export const QUEST_MAX_MARKERS = 5;

const THEME_KEYWORDS: { theme: string; words: string[] }[] = [
  { theme: "Civil War", words: ["civil war", "confederate", "union", "battle", "siege", "fort", "general", "regiment", "1861", "1862", "1863", "1864", "1865"] },
  { theme: "Freedom Trail", words: ["civil rights", "freedom", "selma", "montgomery", "voting", "boycott", "tuskegee", "slavery", "emancipation", "underground railroad"] },
  { theme: "River & Gulf", words: ["river", "gulf", "bayou", "port", "ship", "steamboat", "levee", "flood", "harbor", "maritime", "canal", "dam"] },
  { theme: "Music & Culture", words: ["blues", "jazz", "music", "mardi gras", "zydeco", "rock", "elvis", "song", "musician", "theater"] },
  { theme: "Iron Road", words: ["railroad", "railway", "depot", "highway", "route", "interstate", "locomotive", "bridge"] },
  { theme: "Wings & Wheels", words: ["aviation", "air", "airport", "flight", "automobile", "ford", "space", "nasa"] },
  { theme: "First Peoples", words: ["mound", "native", "indian", "tribe", "cherokee", "creek", "choctaw", "archaeolog"] },
  { theme: "Frontier", words: ["frontier", "pioneer", "trail", "fort", "expedition", "lewis", "clark", "homestead"] },
];

function themeScore(text: string, words: string[]): number {
  let n = 0;
  for (const w of words) if (text.includes(w)) n++;
  return n;
}

export function themeOf(marker: Marker): string {
  const text = `${marker.title}\n${marker.inscription}`.toLowerCase();
  let best = "Local Legends";
  let bestScore = 0;
  for (const t of THEME_KEYWORDS) {
    const s = themeScore(text, t.words);
    if (s > bestScore) {
      bestScore = s;
      best = t.theme;
    }
  }
  return best;
}

const QUEST_NAME_PATTERNS: Record<string, string[]> = {
  "Civil War": ["Echoes of {place}", "{place} Under Fire", "The {place} Campaign"],
  "Freedom Trail": ["The Long March Through {place}", "{place} Freedom Road", "Voices of {place}"],
  "River & Gulf": ["Currents of {place}", "The {place} Waterway", "Tides at {place}"],
  "Music & Culture": ["The {place} Sound", "Stages of {place}", "Songs From {place}"],
  "Iron Road": ["Down the {place} Line", "{place} Crossroads", "Steel Through {place}"],
  "Wings & Wheels": ["{place} Takes Flight", "Fast Times in {place}", "Runways Over {place}"],
  "First Peoples": ["Ancient {place}", "Before {place}", "Mounds of {place}"],
  Frontier: ["The Edge of {place}", "West Into {place}", "Trails to {place}"],
  "Local Legends": ["Tales of {place}", "The {place} Collection", "Markers of {place}"],
};

function questName(theme: string, markers: Marker[]): string {
  const patterns = QUEST_NAME_PATTERNS[theme] ?? QUEST_NAME_PATTERNS["Local Legends"] as string[];
  const place = markers[0]?.location.split(",")[0]?.trim() || markers[0]?.state || "the Territory";
  const idx = hashString(markers.map((m) => m.id).join(",")) % patterns.length;
  return (patterns[idx] as string).replace("{place}", place);
}

function orderNarratively(markers: Marker[]): Marker[] {
  return [...markers].sort((a, b) => {
    if (a.year !== null && b.year !== null && a.year !== b.year) return a.year - b.year;
    if (a.year !== null && b.year === null) return -1;
    if (a.year === null && b.year !== null) return 1;
    return a.id.localeCompare(b.id);
  });
}

/**
 * Group VISIBLE markers into quests. Call only with the visible set —
 * the trigger in the map view enforces the visible-only rule.
 */
export function groupQuestsVisibleOnly(visible: Marker[]): Quest[] {
  const groups = new Map<string, Marker[]>();
  for (const m of visible) {
    const key = `${m.era}||${themeOf(m)}`;
    const list = groups.get(key) ?? [];
    list.push(m);
    groups.set(key, list);
  }
  const quests: Quest[] = [];
  for (const [key, members] of groups) {
    if (members.length < QUEST_MIN_MARKERS) continue;
    const ordered = orderNarratively(members).slice(0, QUEST_MAX_MARKERS);
    const theme = key.split("||")[1] as string;
    quests.push({
      id: `q-${hashString(ordered.map((m) => m.id).join(",")).toString(36)}`,
      name: questName(theme, ordered),
      theme,
      markerIds: ordered.map((m) => m.id),
      summary: `Follow the ${theme.toLowerCase()} thread through ${ordered.length} markers, in story order.`,
      origin: "local",
      completedAt: null,
    });
  }
  quests.sort((a, b) => a.name.localeCompare(b.name));
  return quests;
}

/** Merge fresh quests into cached ones, preserving completion. */
export function mergeQuests(cached: Quest[], fresh: Quest[]): Quest[] {
  const done = new Map(cached.map((q) => [q.id, q]));
  const merged = fresh.map((q) => {
    const old = done.get(q.id);
    return old?.completedAt ? { ...q, completedAt: old.completedAt } : q;
  });
  for (const q of cached) {
    if (q.completedAt && !merged.some((m) => m.id === q.id)) merged.push(q);
  }
  return merged;
}

export function questProgress(
  quest: Quest,
  conquered: string[],
): { done: number; total: number; nextId: string | null; complete: boolean } {
  const done = quest.markerIds.filter((id) => conquered.includes(id)).length;
  const nextId = quest.markerIds.find((id) => !conquered.includes(id)) ?? null;
  return { done, total: quest.markerIds.length, nextId, complete: done === quest.markerIds.length };
}

/**
 * Pickable quests: every quest with at least one unconquered marker.
 * A quest whose markers are ALL conquered (questProgress complete — the
 * same completion state that mints the reward card and fires card-art
 * generation in the conquered view) leaves the pickable list. Partially
 * completed quests stay. The collection shelf is untouched: it reads
 * progress.cards / completedAt directly, never this filter.
 */
export function pickableQuests(quests: Quest[], conquered: string[]): Quest[] {
  return quests.filter((q) => !questProgress(q, conquered).complete);
}

export function questDominantEra(
  quest: Quest,
  lookup: (id: string) => Marker | undefined,
): EraTheme {
  const counts = new Map<EraTheme, number>();
  for (const id of quest.markerIds) {
    const m = lookup(id);
    if (!m) continue;
    counts.set(m.era, (counts.get(m.era) ?? 0) + 1);
  }
  let best: EraTheme = "modern";
  let bestN = -1;
  for (const [era, n] of counts) {
    if (n > bestN) {
      bestN = n;
      best = era;
    }
  }
  return best;
}

/** First sentence of each inscription, trimmed — the card's story beats. */
export function storyBeats(
  quest: Quest,
  lookup: (id: string) => Marker | undefined,
): string[] {
  const beats: string[] = [];
  for (const id of quest.markerIds) {
    const m = lookup(id);
    if (!m) continue;
    const first = stripMarkdown(m.inscription).split(/(?<=[.!?])\s+/)[0]?.trim() ?? "";
    beats.push(first.length > 140 ? `${first.slice(0, 137)}…` : first);
  }
  return beats;
}

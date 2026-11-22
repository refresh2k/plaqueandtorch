/**
 * Shared types for Plaque & Torch.
 */

export interface SeedMarker {
  id: string;
  state: string;
  title: string;
  location: string;
  county: string;
  lat: number | null;
  lng: number | null;
  /** True when the seed carries the full inscription; false = summary only. */
  fullText: boolean;
  inscription: string;
  source: string;
  /**
   * True when the seed carries no Coordinates line and lat/lng resolve to
   * the named town via the bundled city/ZIP tables (same state) instead of
   * the plaque's exact spot. Absent/false = verbatim seed coordinates.
   */
  approxCoords?: boolean;
}

/** Demo era themes — every marker maps to exactly one. */
export type EraTheme = "civil-war" | "bayou" | "modern";

export interface Marker extends SeedMarker {
  era: EraTheme;
  /** Estimated year of the commemorated event, when the text gives one. */
  year: number | null;
}

export interface QuizOption {
  text: string;
}

export interface QuizQuestion {
  question: string;
  options: [string, string, string, string];
  correctIndex: 0 | 1 | 2 | 3;
}

export type InferenceSource = "on_device" | "in_cloud";

export interface GeneratedQuiz {
  questions: [QuizQuestion, QuizQuestion];
  source: InferenceSource;
  /** Honest model note, e.g. "Gemini Nano" or "local fallback". */
  modelNote: string;
}

export interface StoryScript {
  text: string;
  wordCount: number;
  source: InferenceSource;
  modelNote: string;
}

export interface LitCircle {
  lat: number;
  lng: number;
  radiusKm: number;
  /** Why this circle exists (home, marker id, quest id, county key). */
  reason: string;
}

export interface Quest {
  id: string;
  name: string;
  theme: string;
  /** Marker ids in narrative/chronological play order. */
  markerIds: string[];
  summary: string;
  /** Local tonight; cloud linking lands tomorrow. */
  origin: "local" | "cloud";
  completedAt: number | null;
}

export interface RewardCard {
  id: string;
  questId: string;
  questName: string;
  theme: string;
  era: EraTheme;
  markerNames: string[];
  storyBeats: string[];
  earnedAt: number;
  /** Tomorrow: URL of the generated image; null = procedural card. */
  imageUrl: string | null;
}

export interface GameProgress {
  hometown: { label: string; lat: number; lng: number } | null;
  lit: LitCircle[];
  conquered: string[];
  /** Marker ids revealed as rumors (playable, outside lit circles). */
  rumored: string[];
  litCounties: string[];
  litStates: string[];
  quests: Quest[];
  cards: RewardCard[];
  attempts: number;
  conquers: number;
  streakBest: number;
  streakCurrent: number;
  updatedAt: number;
}

export function emptyProgress(): GameProgress {
  return {
    hometown: null,
    lit: [],
    conquered: [],
    rumored: [],
    litCounties: [],
    litStates: [],
    quests: [],
    cards: [],
    attempts: 0,
    conquers: 0,
    streakBest: 0,
    streakCurrent: 0,
    updatedAt: Date.now(),
  };
}

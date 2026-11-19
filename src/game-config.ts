/**
 * Tunable game constants — the open decisions from the brief, picked by feel
 * against the real seed spread (see tuning notes below) and exposed here so
 * playtesting can retune them in one place.
 *
 * Tuning (Nov 18, measured from Lafayette, LA 30.22,-92.02 over the 25-marker
 * LA/MS/AL slice): STARTING_LIT_RADIUS_KM=170 lights 10 markers; from New
 * Orleans it lights ~6. In-slice nearest-neighbor gaps run 0–221 km, so the
 * rumor mechanic (RUMORED_NEXT_COUNT) guarantees the chain never breaks.
 */

/** Lit radius around the typed hometown at game start (km). */
export const STARTING_LIT_RADIUS_KM = 170;

/** Lit radius around each conquered marker (km). */
export const MARKER_REVEAL_RADIUS_KM = 150;

/**
 * Next-nearest unconquered markers revealed as playable rumors on each
 * conquer, even outside lit circles — the chain can always advance.
 */
export const RUMORED_NEXT_COUNT = 2;

/** Conquer this many markers in one county to light the county. */
export const COUNTY_CONQUER_COUNT = 3;

/** Bonus reveal radius around the county centroid when a county lights (km). */
export const COUNTY_BONUS_REVEAL_KM = 80;

/** Bonus reveal radius around the quest centroid on quest completion (km). */
export const QUEST_REVEAL_BONUS_KM = 100;

/** Flappy run length in seconds (brief: 30–40 s). */
export const RUN_DURATION_S = 35;

/** TTS narration script length bounds in words (brief: ~75–100). */
export const STORY_WORDS_MIN = 75;
export const STORY_WORDS_MAX = 100;

/** Quiz questions per marker; both must be correct to conquer. */
export const QUIZ_QUESTION_COUNT = 2;

/** Demo slice states (25 markers with coords). */
export const DEMO_SLICE_STATES = ["Louisiana", "Mississippi", "Alabama"];

/** Under-18 redirect, same as the Booth. */
export const MINOR_REDIRECT = "https://www.disney.com/";

/** localStorage key for the 18+ gate pass. */
export const ADULT_FLAG_KEY = "plaque-torch-adult";

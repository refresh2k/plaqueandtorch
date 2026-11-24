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

/**
 * Runner run-length BACKSTOP in seconds. The run ends when the narration
 * ends; this only bounds a runaway story, it is never the target — the
 * only place a hard cap may end a run. 75 s clears the longest shipped
 * narration file (57.3 s) plus its tail with wide margin.
 */
export const RUN_BACKSTOP_S = 75;

/**
 * Tail in seconds after a narration file's real duration: the run's sized
 * span is durationS + this, so the finish lands just past the last word.
 */
export const NARRATION_FILE_TAIL_S = 2;

/**
 * Grace play in seconds after the narration ends before the quiz appears:
 * the story audio stops, the game plays on for this long, and only then
 * does the run flip to the quiz. Unlike NARRATION_FILE_TAIL_S (which only
 * sizes the track), this one delays the actual finish — and the score
 * snapshots at narration end, so the extra second can never turn a pass
 * into a fail.
 */
export const NARRATION_END_TAIL_S = 1;

/**
 * Shortest sized run in seconds: even a one-line story gets a playable
 * track with a few obstacles. The narration still sets the finish line.
 */
export const RUN_MIN_S = 8;

/**
 * Narration pace estimate (words per second) for sizing the track to the
 * story. Deliberately middling: a story that outlasts its layout sprints
 * on live track, and stars still ahead at story end never count against
 * the pass bar (see `evaluateStoryEnd`).
 */
export const NARRATION_WPS = 2.75;

/**
 * Share of the run's stars that reaches the quiz. Below this at story
 * end the run fails and replays whole, same as a crash.
 */
export const STAR_PASS_RATE = 0.85;

/** TTS narration script length bounds in words (brief: ~75–100). */
export const STORY_WORDS_MIN = 75;
export const STORY_WORDS_MAX = 100;

/** Quiz questions per marker; both must be correct to conquer. */
export const QUIZ_QUESTION_COUNT = 2;

/** Demo slice states (25 markers with coords). */
export const DEMO_SLICE_STATES = ["Louisiana", "Mississippi", "Alabama"];

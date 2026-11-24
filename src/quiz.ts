/**
 * Quiz: 2 questions per marker. Cascade: Nano first (single-turn JSON),
 * then the cloud Flash fallback (Firebase AI Logic on the live project),
 * then a local generator that builds real questions from the
 * inscription's facts (years, numbers, names) with fallback question
 * shapes so every marker always yields a valid quiz. Each step fails
 * soft into the next; the return shape (questions, source, modelNote)
 * always says honestly which step served. Both correct to conquer — one
 * wrong replays the whole run, with a freshly generated quiz.
 */
import { QUIZ_QUESTION_COUNT } from "./game-config.js";
import { hashString, mulberry32 } from "./geo.js";
import { askNano, withTimeout } from "./nano.js";
import { stripMarkdown } from "./story.js";
import type { GeneratedQuiz, Marker, QuizQuestion } from "./types.js";

export interface QuizAnswers {
  picked: number[];
}

export function gradeQuiz(quiz: GeneratedQuiz, answers: QuizAnswers): boolean {
  if (answers.picked.length !== quiz.questions.length) return false;
  return quiz.questions.every((q, i) => answers.picked[i] === q.correctIndex);
}

// ---------------------------------------------------------------------------
// Local generator
// ---------------------------------------------------------------------------

interface Fact {
  kind: "year" | "number" | "name";
  value: string;
  sentence: string;
}

const STOP_NAMES = new Set([
  "The", "This", "That", "These", "Those", "Here", "There", "When", "Where",
  "National", "State", "County", "City", "American", "United States",
  "On", "In", "At", "Of", "From", "To", "With", "By", "For", "As", "Near",
  "After", "Before", "During", "Between", "Through", "Over", "Under",
  "Along", "Across", "A", "An", "And", "But", "Or", "If", "Then",
]);

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 25);
}

function extractFacts(inscription: string): Fact[] {
  const facts: Fact[] = [];
  const clean = stripMarkdown(inscription);
  for (const sentence of splitSentences(clean)) {
    const years = sentence.match(/\b(1[5-9]\d{2}|20[0-2]\d)\b/g) ?? [];
    for (const y of years) facts.push({ kind: "year", value: y, sentence });
    const numbers = sentence.match(/\b\d{1,3}(?:,\d{3})+\b|\b\d{2,4}\b/g) ?? [];
    for (const n of numbers) {
      if (/^(1[5-9]\d{2}|20[0-2]\d)$/.test(n)) continue; // already a year fact
      if (facts.some((f) => f.value === n && f.sentence === sentence)) continue;
      facts.push({ kind: "number", value: n, sentence });
    }
    const names = sentence.match(/\b[A-Z][a-z]+(?:\s+[A-Z][a-z.]+){1,3}/g) ?? [];
    for (const name of names) {
      const n = name.replace(/\s+/g, " ").trim();
      if (STOP_NAMES.has(n.split(" ")[0] ?? "")) continue;
      if (n.length < 5 || n.length > 40) continue;
      if (facts.some((f) => f.kind === "name" && f.value === n)) continue;
      facts.push({ kind: "name", value: n, sentence });
    }
  }
  return facts;
}

function blanked(sentence: string, value: string): string {
  if (!sentence.includes(value)) return sentence;
  // Blank EVERY whole-word occurrence — a repeated fact must not give
  // itself away, and "16" must not eat the "16" in "160".
  const escaped = value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return sentence.replace(new RegExp(`\\b${escaped}\\b`, "g"), "___");
}

function yearDistractors(rng: () => number, year: number): string[] {
  const out = new Set<string>();
  let guard = 0;
  while (out.size < 3 && guard++ < 60) {
    const delta = 1 + Math.floor(rng() * 12);
    const sign = rng() < 0.5 ? -1 : 1;
    const y = year + sign * delta;
    if (y !== year && y >= 1400 && y <= 2030) out.add(String(y));
  }
  for (const d of [5, 10, 25]) {
    if (out.size >= 3) break;
    out.add(String(year + d));
  }
  return [...out].slice(0, 3);
}

function numberDistractors(rng: () => number, raw: string): string[] {
  const base = Number(raw.replace(/,/g, ""));
  const out = new Set<string>();
  let guard = 0;
  while (out.size < 3 && guard++ < 60) {
    const factor = 0.4 + rng() * 1.8;
    const v = Math.max(1, Math.round(base * factor));
    if (v !== base) out.add(v.toLocaleString("en-US"));
  }
  for (const d of [1, 2, 3]) {
    if (out.size >= 3) break;
    out.add(String(base + d));
  }
  return [...out].slice(0, 3);
}

const SPARE_NAMES = [
  "Thomas Hartwell", "Elias Boudreaux", "Margaret Holloway",
  "Samuel Okafor", "William Prescott", "Rosa Delacroix",
];

function nameDistractors(rng: () => number, facts: Fact[], value: string): string[] {
  const others = facts
    .filter((f) => f.kind === "name" && f.value !== value)
    .map((f) => f.value);
  const pool = [...others];
  const spares = [...SPARE_NAMES].sort(() => rng() - 0.5);
  for (const s of spares) {
    if (pool.length >= 3) break;
    if (!pool.includes(s) && s !== value) pool.push(s);
  }
  return pool.slice(0, 3);
}

function shuffled<T>(rng: () => number, items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j] as T, arr[i] as T];
  }
  return arr;
}

function questionFromFact(
  rng: () => number,
  fact: Fact,
  facts: Fact[],
): QuizQuestion | null {
  const line = blanked(fact.sentence, fact.value);
  if (line === fact.sentence) return null;
  // The value must be FULLY hidden: a fact like "18" in a sentence that
  // also holds "1885" would give itself away through the longer number.
  if (line.includes(fact.value)) return null;
  let options: string[];
  if (fact.kind === "year") {
    options = [fact.value, ...yearDistractors(rng, Number(fact.value))];
  } else if (fact.kind === "number") {
    options = [fact.value, ...numberDistractors(rng, fact.value)];
  } else {
    const d = nameDistractors(rng, facts, fact.value);
    if (d.length < 3) return null;
    options = [fact.value, ...d];
  }
  const order = shuffled(rng, [0, 1, 2, 3]);
  const texts = order.map((o) => options[o] as string) as [string, string, string, string];
  const correctIndex = order.indexOf(0) as 0 | 1 | 2 | 3;
  const ask =
    fact.kind === "year"
      ? "In what year did this happen?"
      : fact.kind === "number"
        ? "What number completes this line?"
        : "Who or what completes this line?";
  return {
    question: `${ask}\n“${line}”`,
    options: texts,
    correctIndex,
  };
}

const OTHER_COUNTIES = [
  "Jefferson County", "Orleans Parish", "Madison County", "Hinds County",
  "Mobile County", "East Baton Rouge Parish", "Adams County", "Shelby County",
];

function countyFallbackQuestion(rng: () => number, marker: Marker): QuizQuestion {
  const county = marker.county || "Orleans Parish";
  const distract = shuffled(
    rng,
    OTHER_COUNTIES.filter((c) => c !== county),
  ).slice(0, 3);
  const options = shuffled(rng, [county, ...distract]) as [string, string, string, string];
  return {
    question: `“${stripMarkdown(marker.title)}” stands in which county or parish?`,
    options,
    correctIndex: options.indexOf(county) as 0 | 1 | 2 | 3,
  };
}

function wordFallbackQuestion(rng: () => number, marker: Marker): QuizQuestion | null {
  const words = [
    ...new Set(
      stripMarkdown(marker.inscription)
        .toLowerCase()
        .replace(/[^a-z\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 6),
    ),
  ];
  if (words.length === 0) return null;
  const real = words[Math.floor(rng() * words.length)] as string;
  const ABSENT = ["lighthouse", "railroad", "observatory", "vineyard", "foundry", "granary", "telegraph", "balloon"];
  const absent = ABSENT.filter((w) => !words.includes(w)).slice(0, 3);
  if (absent.length < 3) return null;
  const options = shuffled(rng, [real, ...absent]) as [string, string, string, string];
  return {
    question: `Which of these words appears in this marker's inscription?`,
    options,
    correctIndex: options.indexOf(real) as 0 | 1 | 2 | 3,
  };
}

const OTHER_STATES = [
  "Louisiana", "Mississippi", "Alabama", "Texas", "Florida", "Tennessee",
  "Arkansas", "Georgia", "Virginia", "Ohio", "Kansas", "Oregon",
];

function stateFallbackQuestion(rng: () => number, marker: Marker): QuizQuestion | null {
  const distract = shuffled(
    rng,
    OTHER_STATES.filter((s) => s !== marker.state),
  ).slice(0, 3);
  if (distract.length < 3) return null;
  const options = shuffled(rng, [marker.state, ...distract]) as [string, string, string, string];
  return {
    question: `“${stripMarkdown(marker.title)}” stands in which state?`,
    options,
    correctIndex: options.indexOf(marker.state) as 0 | 1 | 2 | 3,
  };
}

/** Longest gameplay ever waits on the cloud quiz step. */
export const CLOUD_QUIZ_TIMEOUT_MS = 8000;
/**
 * Longest the cascade waits on the Nano quiz step. Desktop Chrome can
 * expose a present-but-unready Nano (a create() pended on a model
 * download); past this bound the cascade moves on to the cloud step.
 */
export const NANO_QUIZ_TIMEOUT_MS = 8000;

/** Attempt-specific seed for the local generator (fresh quiz per try). */
export interface LocalQuizOptions {
  attempt?: number;
  salt?: string | number;
}

export interface GenerateQuizOptions extends LocalQuizOptions {
  /** Override the cloud-step timeout (tests). Defaults to 8 s. */
  cloudTimeoutMs?: number;
  /** Override the Nano-step timeout (tests). Defaults to 8 s. */
  nanoTimeoutMs?: number;
}

/**
 * Mint a per-run-start quiz salt: a fresh nonce for every initial play,
 * crash restart, fall-short restart, failed-quiz retry, and fresh
 * re-entry, so no two starts ever ask any quiz tier the same question.
 * Randomness is fine — tests pass explicit salts and stay reproducible.
 */
export function mintQuizSalt(): string {
  return (
    Date.now().toString(36) +
    "-" +
    Math.floor(Math.random() * 36 ** 8).toString(36)
  );
}

/**
 * Variation directive for the AI quiz tiers, derived from the run start's
 * attempt + salt. Empty when no attempt info is present (unseeded calls
 * keep their historical prompts byte-identical); otherwise the salt is
 * PART of what the model is asked, so a regenerated quiz actually comes
 * back different instead of the tier's canonical answer. Shared by the
 * Nano and cloud prompts — both tiers must vary, not just the local one.
 */
export function quizVariationDirective(opts: LocalQuizOptions): string {
  if (opts.attempt === undefined && opts.salt === undefined) return "";
  return (
    ` This is quiz variation "${opts.attempt ?? 0}:${opts.salt ?? ""}": ` +
    `ask about DIFFERENT facts and angles than any other variation — ` +
    `vary WHICH facts you choose, not just the wording.`
  );
}

function seedFor(marker: Marker, opts: LocalQuizOptions): string {
  // No attempt info: the historical seed, so unseeded calls stay exactly
  // as deterministic as before. Any attempt info varies the seed, so
  // offline retries never repeat identical questions.
  if (opts.attempt === undefined && opts.salt === undefined) {
    return `quiz:${marker.id}`;
  }
  return `quiz:${marker.id}:${opts.attempt ?? 0}:${opts.salt ?? ""}`;
}

/**
 * Local quiz — same marker + same seed always yields a valid quiz.
 * Pass the attempt (and a retry salt) so every try varies.
 */
export function buildQuizLocally(
  marker: Marker,
  opts: LocalQuizOptions = {},
): GeneratedQuiz {
  const rng = mulberry32(hashString(seedFor(marker, opts)));
  const facts = extractFacts(marker.inscription);
  // Prefer one year/number fact and one name fact for variety — shuffled
  // within each group so the attempt seed varies WHICH facts serve, not
  // just the distractors and option order.
  const ordered = [
    ...shuffled(rng, facts.filter((f) => f.kind !== "name")),
    ...shuffled(rng, facts.filter((f) => f.kind === "name")),
  ];
  const questions: QuizQuestion[] = [];
  const usedSentences = new Set<string>();
  for (const fact of ordered) {
    if (questions.length >= QUIZ_QUESTION_COUNT) break;
    if (usedSentences.has(fact.sentence)) continue;
    const q = questionFromFact(rng, fact, facts);
    if (q) {
      questions.push(q);
      usedSentences.add(fact.sentence);
    }
  }
  if (questions.length < QUIZ_QUESTION_COUNT) {
    questions.push(countyFallbackQuestion(rng, marker));
  }
  if (questions.length < QUIZ_QUESTION_COUNT) {
    questions.push(
      wordFallbackQuestion(rng, marker) ??
        stateFallbackQuestion(rng, marker) ??
        countyFallbackQuestion(rng, marker),
    );
  }
  return {
    questions: questions.slice(0, QUIZ_QUESTION_COUNT) as [QuizQuestion, QuizQuestion],
    source: "on_device",
    modelNote: "local generator",
  };
}

// ---------------------------------------------------------------------------
// Nano path
// ---------------------------------------------------------------------------

export const QUIZ_PROMPT = (
  title: string,
  inscription: string,
  opts: LocalQuizOptions = {},
): string =>
  `Write exactly 2 multiple-choice quiz questions about this historical marker. ` +
  `Reply with ONLY a JSON array, no other text: ` +
  `[{"q":"...","options":["A","B","C","D"],"answer":0}] where answer is the correct option index 0-3.\n` +
  `Title: ${title}\nInscription: ${inscription.slice(0, 2000)}` +
  quizVariationDirective(opts);

/** Parse + validate model JSON into questions; null when unusable. */
export function parseNanoQuiz(raw: string): [QuizQuestion, QuizQuestion] | null {
  const start = raw.indexOf("[");
  const end = raw.lastIndexOf("]");
  if (start < 0 || end <= start) return null;
  try {
    const arr = JSON.parse(raw.slice(start, end + 1)) as unknown;
    if (!Array.isArray(arr) || arr.length < 2) return null;
    const out: QuizQuestion[] = [];
    for (const item of arr.slice(0, 2)) {
      if (typeof item !== "object" || item === null) return null;
      const rec = item as Record<string, unknown>;
      const q = rec.q ?? rec.question;
      const options = rec.options;
      const answer = rec.answer ?? rec.correctIndex;
      if (typeof q !== "string" || q.trim().length < 8) return null;
      if (!Array.isArray(options) || options.length !== 4) return null;
      if (!options.every((o) => typeof o === "string" && o.trim().length > 0)) return null;
      if (typeof answer !== "number" || ![0, 1, 2, 3].includes(answer)) return null;
      out.push({
        question: q.trim(),
        options: (options as string[]).map((o) => o.trim()) as [string, string, string, string],
        correctIndex: answer as 0 | 1 | 2 | 3,
      });
    }
    return out as [QuizQuestion, QuizQuestion];
  } catch {
    return null;
  }
}

/**
 * Nano → cloud Flash → local generator. Every step fails soft into the
 * next: Nano missing/unusable/stalled, cloud error/timeout/unusable
 * reply, and the local generator (seeded by this attempt) always
 * serves. Gameplay never waits on either AI step past its timeout.
 */
export async function generateQuiz(
  marker: Marker,
  opts: GenerateQuizOptions = {},
): Promise<GeneratedQuiz> {
  try {
    const raw = await withTimeout(
      askNano(
        QUIZ_PROMPT(marker.title, stripMarkdown(marker.inscription), opts),
      ),
      opts.nanoTimeoutMs ?? NANO_QUIZ_TIMEOUT_MS,
      "Nano quiz",
    );
    const parsed = parseNanoQuiz(raw);
    if (parsed) {
      return { questions: parsed, source: "on_device", modelNote: "Gemini Nano" };
    }
  } catch {
    // Fall through to the cloud Flash fallback.
  }
  try {
    // Dynamic import: cloud.ts parses replies with parseNanoQuiz from
    // this module, so a static import would cycle quiz ↔ cloud. The
    // import rides inside the timeout so the whole cloud step is
    // bounded, not just the network call. The attempt + salt ride into
    // the cloud prompt too — a salt that only seeded the local tier
    // would leave the cloud's canonical answer identical every attempt.
    const questions = await withTimeout(
      import("./cloud.js").then((m) =>
        m.generateQuizInCloud(marker, {
          attempt: opts.attempt,
          salt: opts.salt,
        }),
      ),
      opts.cloudTimeoutMs ?? CLOUD_QUIZ_TIMEOUT_MS,
      "Cloud quiz",
    );
    const [first, second] = questions;
    if (first && second) {
      return {
        questions: [first, second],
        source: "in_cloud",
        modelNote: "Gemini Flash (cloud)",
      };
    }
  } catch {
    // Fall through to the local generator.
  }
  return buildQuizLocally(marker, opts);
}

// ---------------------------------------------------------------------------
// Attempt slot consume (Run X8)
// ---------------------------------------------------------------------------

/**
 * Longest the story-to-quiz handoff waits on this attempt's still-flying
 * background quiz. Matches the X7 8 s bounds, so a working AI step
 * (which settles inside its own bound) is never preempted — past this
 * the run quizzes the fresh local quiz instead of holding the
 * story-to-quiz transition.
 */
export const QUIZ_TAKE_TIMEOUT_MS = 8000;

export interface TakeAttemptQuizOptions extends LocalQuizOptions {
  /** Override the handoff wait (tests). Defaults to 8 s. */
  quizTimeoutMs?: number;
}

/**
 * Consume this attempt's background quiz at story end. No in-flight
 * generation: the standing quiz (prep's settled result, or a regen
 * adopted mid-run). Still flying: wait up to the bound, then the FRESH
 * local quiz for this attempt — never the previous attempt's questions.
 * Failed: the fresh local quiz at once. Never starts a new generation:
 * the run start owns kick-off; this only reads the attempt's slot.
 */
export async function takeAttemptQuiz(
  marker: Marker,
  standing: GeneratedQuiz,
  pending: Promise<GeneratedQuiz> | null,
  opts: TakeAttemptQuizOptions = {},
): Promise<GeneratedQuiz> {
  if (!pending) return standing;
  try {
    return await withTimeout(
      pending,
      opts.quizTimeoutMs ?? QUIZ_TAKE_TIMEOUT_MS,
      "Attempt quiz",
    );
  } catch {
    return buildQuizLocally(marker, opts);
  }
}

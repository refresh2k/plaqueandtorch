/**
 * Narration: Gemini TTS storyteller voice on the quota sample marker,
 * Web Speech (`speechSynthesis`) everywhere else — zero quota, costs
 * nothing. Never gates gameplay: when no voice exists, narration
 * resolves silently and the run still plays; when TTS fails, Web
 * Speech covers the run instead of failing it.
 */
import { synthesizeNarrationInCloud } from "./cloud.js";
import { isQuotaConfigured } from "./quota-app.js";
import { NARRATION_WPS, RUN_DURATION_S, RUN_MIN_S } from "./game-config.js";

export type NarratorKind = "web-speech" | "gemini-tts" | "silent";

/**
 * Quota-window sample gate: Gemini TTS narrates ONE seeded marker run
 * (First Rock Salt Mine, Avery Island — first stop of the Baton Rouge
 * quest chain), keeping Sprint 2 quota to a single sample voice. Every
 * other marker stays on Web Speech. After the Nov 23 point-back, make
 * `isStorytellerSample` return true to voice every run from the game's
 * own project (see QUOTA-POINTBACK.md).
 */
export const STORYTELLER_SAMPLE_MARKER_ID = "la-05";

export function isStorytellerSample(markerId: string | undefined): boolean {
  return markerId === STORYTELLER_SAMPLE_MARKER_ID;
}

let geminiPreferred = false;

/** Flip on once the quota account + voice are wired (main.ts boot). */
export function preferGeminiTts(on: boolean): void {
  geminiPreferred = on;
}

export function narratorKind(markerId?: string): NarratorKind {
  if (geminiPreferred && isQuotaConfigured() && isStorytellerSample(markerId)) {
    return "gemini-tts";
  }
  if (typeof speechSynthesis !== "undefined") return "web-speech";
  return "silent";
}

/**
 * Narration generation: every `narrate` captures the current value, every
 * `stopNarration` bumps it. Cloud synthesis is async, so a stop usually
 * lands while synthesis is still in flight — no AudioContext exists yet
 * to close. The token is what reaches that voice anyway: when the stale
 * synthesis resolves, its generation no longer matches and it never
 * plays. Firebase AI Logic `generateContent` takes no AbortSignal, so
 * the in-flight synthesis itself cannot be cancelled — the token check
 * at play time is the guarantee, not the abort.
 *
 * RUN-TTS-TIMING PROTOCOL (next run): the run ends when the narration
 * promise resolves, so a stale narration resolving late must never end
 * a new run. Capture `narrationGeneration()` next to the `narrate` call
 * and only end the run when the captured token still matches at resolve
 * time — the token below is what makes that safe.
 */
let narrationGen = 0;

/** Current narration generation for the run-tts-timing protocol above. */
export function narrationGeneration(): number {
  return narrationGen;
}

/**
 * Estimated narration length in seconds, for sizing the run's track and
 * star layout to the story up front: word count at the narrator's pace,
 * clamped to the playable span. The run still ends on the live narration
 * promise resolving — this only lays out a track the story can fill.
 * (The storyteller path learns its exact clip length at decode time, mid
 * run — too late to size this run's layout, so it shares the estimate.)
 */
export function estimateNarrationS(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.min(
    RUN_DURATION_S,
    Math.max(RUN_MIN_S, words / NARRATION_WPS),
  );
}

function speakWeb(text: string, onend: () => void): void {
  try {
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.0;
    utter.onend = onend;
    utter.onerror = onend;
    speechSynthesis.cancel();
    speechSynthesis.speak(utter);
  } catch {
    onend();
  }
}

/** Resolver for the in-flight Web Speech narration, if any. */
let pendingWebResolve: (() => void) | null = null;

function speakWebTracked(text: string): Promise<void> {
  return new Promise<void>((resolve) => {
    pendingWebResolve = resolve;
    speakWeb(text, () => {
      if (pendingWebResolve === resolve) pendingWebResolve = null;
      resolve();
    });
  });
}

/**
 * Narrate a story script for `markerId`. Resolves when narration ends
 * (or immediately when silent). The game run ends on this promise — it
 * is the run's finish line. A narration stopped before its voice starts
 * still resolves — promptly, never hanging — but plays nothing.
 */
export async function narrate(
  text: string,
  markerId?: string,
): Promise<NarratorKind> {
  const kind = narratorKind(markerId);
  const gen = narrationGen;
  if (kind === "web-speech") {
    await speakWebTracked(text);
    return kind;
  }
  if (kind === "gemini-tts") {
    try {
      const audio = await synthesizeNarrationInCloud(text);
      // Stale synthesis (a stop landed mid-flight): never play the dead
      // run's narration, never fall through to playback.
      if (gen !== narrationGen) return kind;
      await playBuffer(audio, gen);
      return kind;
    } catch {
      // Stale failure (stop landed mid-flight): stay silent — a fallback
      // here would speak the dead run's script over the new run's voice.
      if (gen !== narrationGen) return kind;
      // Quota or wiring issue: fall back to Web Speech, never fail the run.
      await speakWebTracked(text);
      return "web-speech";
    }
  }
  return kind;
}

let activeCtx: AudioContext | null = null;
let activeSource: AudioBufferSourceNode | null = null;
/** Resolver for the in-flight `playBuffer` wait, if any. */
let pendingPlayResolve: (() => void) | null = null;

async function playBuffer(buf: ArrayBuffer, gen: number): Promise<void> {
  if (gen !== narrationGen) return;
  const Ctor: typeof AudioContext | undefined =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return;
  const ctx = new Ctor();
  activeCtx = ctx;
  let src: AudioBufferSourceNode | null = null;
  try {
    await ctx.resume().catch(() => undefined);
    if (gen !== narrationGen) return;
    const data = await ctx.decodeAudioData(buf.slice(0));
    // A stop that landed during decode still wins: never start playback.
    if (gen !== narrationGen) return;
    await new Promise<void>((resolve) => {
      pendingPlayResolve = resolve;
      let capId = 0;
      const done = (): void => {
        clearTimeout(capId);
        if (pendingPlayResolve === resolve) pendingPlayResolve = null;
        resolve();
      };
      src = ctx.createBufferSource();
      activeSource = src;
      src.buffer = data;
      src.onended = done;
      src.connect(ctx.destination);
      try {
        src.start();
      } catch {
        done();
        return;
      }
      // A suspended context (no gesture yet) never fires onended: cap
      // the wait at the clip length plus a tail so we never hang.
      const capMs = Math.min(120000, data.duration * 1000 + 4000);
      capId = window.setTimeout(done, capMs);
    });
  } finally {
    // A newer voice may have taken over since: only release our own.
    if (src && activeSource === src) activeSource = null;
    if (activeCtx === ctx) activeCtx = null;
    await ctx.close().catch(() => undefined);
  }
}

export function stopNarration(): void {
  // Bump first: any in-flight synthesis whose generation no longer
  // matches is stale and will never play (see `narrate`).
  narrationGen++;
  try {
    speechSynthesis?.cancel();
  } catch {
    // No speech engine — nothing to stop.
  }
  // `speechSynthesis.cancel()` is unreliable on some Android Chrome
  // builds — the utterance end/error event may never fire. Resolve the
  // tracked Web Speech wait directly so a stopped narration never hangs
  // its `narrate` promise; a late engine event re-resolves harmlessly.
  if (pendingWebResolve) {
    const resolve = pendingWebResolve;
    pendingWebResolve = null;
    resolve();
  }
  if (activeSource) {
    const src = activeSource;
    activeSource = null;
    try {
      src.onended = null;
      src.stop();
    } catch {
      // Already stopped — the context close below still silences.
    }
  }
  if (activeCtx) {
    const ctx = activeCtx;
    activeCtx = null;
    void ctx.close().catch(() => undefined);
  }
  // Drop the pending playback wait so the stopped `narrate` promise
  // resolves now instead of hanging to its 120 s cap — without playing.
  if (pendingPlayResolve) {
    const resolve = pendingPlayResolve;
    pendingPlayResolve = null;
    resolve();
  }
}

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

/**
 * Longest single Web Speech utterance in characters. Android Chrome's
 * speech engine truncates long single utterances mid-sentence (typically
 * past ~15–20 s of audio), so scripts are split into sentence-aligned
 * chunks under this cap and queued back to back instead of spoken whole.
 */
export const SPEECH_CHUNK_MAX = 180;

/**
 * Split a narration script into sentence-aligned chunks of at most
 * SPEECH_CHUNK_MAX characters: whole sentences pack greedily into each
 * chunk, and a single sentence longer than the cap splits at a word
 * boundary. Order is preserved — `chunks.join(" ")` is the script back
 * for the single-space scripts the story writers emit.
 */
export function chunkSpeechScript(text: string): string[] {
  const sentences = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  // A lone over-long sentence splits at word boundaries first, so the
  // pack step below only ever joins pieces that fit the cap.
  const pieces: string[] = [];
  for (const sentence of sentences) {
    if (sentence.length <= SPEECH_CHUNK_MAX) {
      pieces.push(sentence);
      continue;
    }
    let words = "";
    for (const word of sentence.split(/\s+/).filter(Boolean)) {
      // A single word past the cap cannot split at a boundary — hard-cut
      // it so no chunk ever exceeds the cap.
      let rest = word;
      while (rest.length > SPEECH_CHUNK_MAX) {
        if (words) {
          pieces.push(words);
          words = "";
        }
        pieces.push(rest.slice(0, SPEECH_CHUNK_MAX));
        rest = rest.slice(SPEECH_CHUNK_MAX);
      }
      const candidate = words ? `${words} ${rest}` : rest;
      if (candidate.length <= SPEECH_CHUNK_MAX) {
        words = candidate;
      } else {
        pieces.push(words);
        words = rest;
      }
    }
    if (words) pieces.push(words);
  }
  const chunks: string[] = [];
  let current = "";
  for (const piece of pieces) {
    const candidate = current ? `${current} ${piece}` : piece;
    if (candidate.length <= SPEECH_CHUNK_MAX) {
      current = candidate;
    } else {
      if (current) chunks.push(current);
      current = piece;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

/**
 * Web Speech delivery tuning: a slightly relaxed rate reads noticeably
 * more natural than 1.0 on phone TTS engines; pitch stays neutral.
 * Applied to every chunk of every web-speech narration.
 */
export const NARRATION_RATE = 0.95;
export const NARRATION_PITCH = 1.0;

/**
 * Pick the best narration voice from the engine's list, most natural
 * first: the Google US English voice, then any Google English voice,
 * then any en-US network ("natural") voice, then any en-US voice, then
 * the engine default. Returns null when the list is empty — the caller
 * then leaves the utterance voice unset, which is today's behavior: the
 * engine default speaks. Pure: stub-friendly for the preference tests.
 */
export function pickNarrationVoice(
  voices: readonly SpeechSynthesisVoice[],
): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null;
  const lang = (v: SpeechSynthesisVoice): string =>
    v.lang.toLowerCase().replace(/_/g, "-");
  const isEnglish = (v: SpeechSynthesisVoice): boolean =>
    lang(v).startsWith("en");
  const isUsEnglish = (v: SpeechSynthesisVoice): boolean =>
    lang(v) === "en-us" || lang(v).startsWith("en-us-");
  const isGoogle = (v: SpeechSynthesisVoice): boolean =>
    v.name.toLowerCase().includes("google");
  const isNetwork = (v: SpeechSynthesisVoice): boolean =>
    v.localService === false || v.name.toLowerCase().includes("natural");
  return (
    voices.find((v) => isGoogle(v) && isUsEnglish(v)) ??
    voices.find((v) => isGoogle(v) && isEnglish(v)) ??
    voices.find((v) => isUsEnglish(v) && isNetwork(v)) ??
    voices.find((v) => isUsEnglish(v)) ??
    voices.find((v) => v.default) ??
    null
  );
}

/** Session cache for the resolved narration voice. */
let cachedVoice: SpeechSynthesisVoice | null | undefined;
let voicesListenerAttached = false;

function readVoiceList(): SpeechSynthesisVoice[] {
  try {
    if (typeof speechSynthesis === "undefined") return [];
    if (typeof speechSynthesis.getVoices !== "function") return [];
    return speechSynthesis.getVoices() ?? [];
  } catch {
    return [];
  }
}

/**
 * Resolve the session's narration voice. Voice lists load asynchronously
 * on Android: when the list starts empty, wait for `voiceschanged` (with
 * a short timeout fallback) so the FIRST narration of a session also
 * gets the chosen voice, not the default. The resolved voice is cached
 * for the session and re-resolved if the engine's list changes. Always
 * settles — a narration never hangs waiting for voices.
 */
export function resolveNarrationVoice(): Promise<SpeechSynthesisVoice | null> {
  if (cachedVoice !== undefined) return Promise.resolve(cachedVoice);
  let hasVoiceApi = false;
  try {
    hasVoiceApi =
      typeof speechSynthesis !== "undefined" &&
      typeof speechSynthesis.getVoices === "function";
    // Re-resolve if the engine's voice list changes mid-session.
    if (typeof speechSynthesis !== "undefined" && !voicesListenerAttached) {
      voicesListenerAttached = true;
      const invalidate = (): void => {
        cachedVoice = undefined;
      };
      if (typeof speechSynthesis.addEventListener === "function") {
        speechSynthesis.addEventListener("voiceschanged", invalidate);
      } else if ("onvoiceschanged" in speechSynthesis) {
        speechSynthesis.onvoiceschanged = invalidate;
      }
    }
  } catch {
    // No speech engine — fall through to the default-voice result.
  }
  // An engine without a voice API has nothing to wait for: default voice.
  if (!hasVoiceApi) {
    cachedVoice = null;
    return Promise.resolve(cachedVoice);
  }
  const first = readVoiceList();
  if (first.length > 0) {
    cachedVoice = pickNarrationVoice(first);
    return Promise.resolve(cachedVoice);
  }
  return new Promise<SpeechSynthesisVoice | null>((resolve) => {
    let settled = false;
    const finish = (): void => {
      if (settled) return;
      settled = true;
      cachedVoice = pickNarrationVoice(readVoiceList());
      resolve(cachedVoice);
    };
    const timer = setTimeout(finish, 800);
    try {
      if (
        typeof speechSynthesis !== "undefined" &&
        typeof speechSynthesis.addEventListener === "function"
      ) {
        speechSynthesis.addEventListener(
          "voiceschanged",
          () => {
            clearTimeout(timer);
            finish();
          },
          { once: true },
        );
      }
    } catch {
      clearTimeout(timer);
      finish();
    }
  });
}

function speakWeb(text: string, onend: () => void): void {
  const gen = narrationGen;
  const chunks = chunkSpeechScript(text);
  // An empty script has no voice: resolve without touching the engine.
  if (chunks.length === 0) {
    onend();
    return;
  }
  try {
    speechSynthesis.cancel();
  } catch {
    // No speech engine — the chunk attempts below still resolve.
  }
  // Resolve the session voice once per narration: every chunk below
  // shares it. A stop landing mid-resolve still wins via the generation
  // check — the stale queue speaks nothing and resolves promptly.
  void resolveNarrationVoice().then((voice) => {
    if (gen !== narrationGen) {
      onend();
      return;
    }
    speakQueue(voice);
  });
  return;
  function speakQueue(voice: SpeechSynthesisVoice | null): void {
    let index = 0;
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      onend();
    };
    // A chunk ending — or erroring — advances the queue; the tracked
    // promise resolves only after the LAST chunk. A stop (or a newer
    // narration) bumps the generation, and a stale queue never speaks
    // another chunk — matching the stale-synthesis guarantee in `narrate`.
    const advance = (): void => {
      if (done || gen !== narrationGen) {
        finish();
        return;
      }
      index++;
      if (index >= chunks.length) {
        finish();
        return;
      }
      speakChunk();
    };
    const speakChunk = (): void => {
      if (done || gen !== narrationGen) {
        finish();
        return;
      }
      try {
        const utter = new SpeechSynthesisUtterance(chunks[index]);
        // A null voice leaves the utterance unset: the engine default
        // speaks, exactly today's behavior when no voices are available.
        if (voice) utter.voice = voice;
        utter.rate = NARRATION_RATE;
        utter.pitch = NARRATION_PITCH;
        utter.onend = advance;
        utter.onerror = advance;
        speechSynthesis.speak(utter);
      } catch {
        // A chunk the engine rejects must not hang the run: skip it.
        advance();
      }
    };
    speakChunk();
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

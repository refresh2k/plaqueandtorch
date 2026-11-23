/**
 * Narration: pre-generated storyteller audio files (`public/narration/`,
 * one per marker, listed in its `manifest.json`), played directly with
 * an audio element — no per-play generation, no cloud call. Web Speech
 * (`speechSynthesis`) with the chosen on-device voice covers any file
 * failure (missing, unloadable, mid-play error). Never gates gameplay:
 * when no voice exists, narration resolves silently and the run still
 * plays; when the file fails, Web Speech covers the run instead.
 */
import narrationManifest from "../public/narration/manifest.json";
import {
  NARRATION_FILE_TAIL_S,
  NARRATION_WPS,
  RUN_BACKSTOP_S,
  RUN_MIN_S,
} from "./game-config.js";

export type NarratorKind = "narration-file" | "web-speech" | "silent";

interface NarrationManifestEntry {
  file: string;
  durationS: number;
}

interface NarrationManifestFile {
  entries: Record<string, NarrationManifestEntry>;
}

/** Manifest entries by marker id (bundled at build time, offline-safe). */
const manifestEntries: Record<string, NarrationManifestEntry> =
  (narrationManifest as unknown as NarrationManifestFile).entries ?? {};

/** True when the pre-generation run shipped narration audio for `markerId`. */
export function hasNarrationFile(markerId: string | undefined): boolean {
  return (
    typeof markerId === "string" &&
    manifestEntries[markerId] !== undefined &&
    typeof manifestEntries[markerId]?.file === "string"
  );
}

function narrationBase(): string {
  const base = import.meta.env.BASE_URL ?? "/";
  return base.endsWith("/") ? base : `${base}/`;
}

/** Playback URL for a marker's pre-generated narration, or null. */
export function narrationFileUrl(markerId: string | undefined): string | null {
  if (!hasNarrationFile(markerId)) return null;
  const entry = manifestEntries[markerId as string] as NarrationManifestEntry;
  return `${narrationBase()}narration/${entry.file}`;
}

/**
 * Longest a file wait may run: the manifest clip length plus a tail,
 * capped — the same shape as the retired buffer path's cap. A stalled
 * element (network hang, suspended output) that hits it ends the run
 * without a fallback voice doubling the file.
 */
function narrationCapMs(markerId: string): number {
  const durationS = manifestEntries[markerId]?.durationS;
  if (typeof durationS !== "number" || !(durationS > 0)) return 120000;
  return Math.min(120000, Math.ceil(durationS * 1000) + 4000);
}

/** True when the runtime can play audio elements (every browser). */
function canPlayAudio(): boolean {
  return typeof Audio !== "undefined";
}

export function narratorKind(markerId?: string): NarratorKind {
  if (hasNarrationFile(markerId) && canPlayAudio()) return "narration-file";
  if (typeof speechSynthesis !== "undefined") return "web-speech";
  return "silent";
}

/**
 * Narration generation: every `narrate` captures the current value, every
 * `stopNarration` bumps it. File playback is async, so a stop usually
 * lands while the clip is still playing — the token is what reaches
 * that voice anyway: when the stale wait resolves, its generation no
 * longer matches and it never falls back to speech over the new run's
 * voice. Stopping the audio element itself is synchronous in
 * `stopNarration`; the token check at resolve time is the guarantee,
 * not the pause.
 *
 * RUN-TTS-TIMING PROTOCOL: the run ends when the narration promise
 * resolves, so a stale narration resolving late must never end a new
 * run. Capture `narrationGeneration()` next to the `narrate` call and
 * only end the run when the captured token still matches at resolve
 * time — the token below is what makes that safe.
 */
let narrationGen = 0;

/** Current narration generation for the run-tts-timing protocol above. */
export function narrationGeneration(): number {
  return narrationGen;
}

/**
 * Real narration file length in seconds from the manifest, or null when
 * the marker has no shipped file (or its entry has no usable duration).
 */
export function narrationDurationS(markerId: string | undefined): number | null {
  if (typeof markerId !== "string") return null;
  const durationS = manifestEntries[markerId]?.durationS;
  return typeof durationS === "number" && durationS > 0 ? durationS : null;
}

/**
 * Run span in seconds, for sizing the run's track and star layout to the
 * story up front. A marker WITH a narration file gets the file's real
 * manifest duration plus a short tail, so the track fits the voice. Web
 * Speech and silent runs (no file) size from the word count at the
 * narrator's pace. Both clamp only to the playable span — the run still
 * ends on the live narration promise resolving, never on a cap.
 */
export function estimateNarrationS(text: string, markerId?: string): number {
  const fileS = narrationDurationS(markerId);
  if (fileS !== null) {
    return Math.min(
      RUN_BACKSTOP_S,
      Math.max(RUN_MIN_S, fileS + NARRATION_FILE_TAIL_S),
    );
  }
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.min(
    RUN_BACKSTOP_S,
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

/**
 * Gap between a `speechSynthesis.cancel()` and the first `speak()`, in ms.
 * Android Chrome swallows an utterance spoken in the same tick as a cancel
 * — chunk 1 never starts, fires no event, and the queue hangs in silence.
 * Speaking on a later task keeps the cancel's clearing without its swallow.
 */
export const SPEECH_CANCEL_GAP_MS = 100;

/**
 * Start watchdog per Web Speech chunk, in ms. A chunk that fires no
 * onstart/onend/onerror within this long of `speak()` is retried once,
 * then skipped — a swallowed chunk never hangs the narration silently.
 */
export const SPEECH_START_WATCHDOG_MS = 1500;

/**
 * True when the speech engine holds speech worth clearing (speaking,
 * queued, or paused). An idle engine needs no `cancel()` — and skipping
 * it is exactly what keeps chunk 1 out of the cancel-swallow window.
 * Engines without readable state (older builds, test stubs) report busy,
 * preserving the historical always-cancel behavior there.
 */
function speechEngineBusy(): boolean {
  try {
    if (typeof speechSynthesis === "undefined") return false;
    const s = speechSynthesis as unknown as {
      speaking?: unknown;
      pending?: unknown;
      paused?: unknown;
    };
    const states = [s.speaking, s.pending, s.paused];
    if (!states.some((v) => typeof v === "boolean")) return true;
    return states.some((v) => v === true);
  } catch {
    return true;
  }
}

function speakWeb(text: string, onend: () => void): void {
  const gen = narrationGen;
  const chunks = chunkSpeechScript(text);
  // An empty script has no voice: resolve without touching the engine.
  if (chunks.length === 0) {
    onend();
    return;
  }
  // Clear stale queued speech — but only when the engine actually holds
  // some. An unconditional cancel in the same tick as chunk 1's speak()
  // is the Android swallow: chunk 1 dies eventless and hangs the queue.
  let didCancel = false;
  if (speechEngineBusy()) {
    try {
      speechSynthesis.cancel();
      didCancel = true;
    } catch {
      // No speech engine — the chunk attempts below still resolve.
    }
  }
  // Resolve the session voice once per narration — but never let chunk 1
  // wait for it: on Android builds where `voiceschanged` never fires
  // promptly, resolve-then-speak stalls the whole fallback in silence.
  // Chunk 1 speaks at once with the engine default voice; the resolved
  // session voice applies from chunk 2 onward — or to chunk 1 as well
  // when resolution already landed before it starts. The fast paths in
  // `resolveNarrationVoice` populate the cache synchronously, so the
  // snapshot below already holds the voice whenever the list was ready.
  void resolveNarrationVoice().then((voice) => {
    sessionVoice = voice;
  });
  let sessionVoice: SpeechSynthesisVoice | null | undefined = cachedVoice;
  // After a cancel, chunk 1 waits out the swallow window before speaking;
  // without a cancel there is no window and it speaks at once, as today.
  // (A stop landing in the gap still resolves: the queue's first act is
  // the generation check, and the stop resolves the tracked wait anyway.)
  if (didCancel) {
    setTimeout(speakQueue, SPEECH_CANCEL_GAP_MS);
  } else {
    speakQueue();
  }
  return;
  function speakQueue(): void {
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
    // another chunk — matching the stale-file guarantee in `narrate`.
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
    const speakChunk = (attempt = 0): void => {
      if (done || gen !== narrationGen) {
        finish();
        return;
      }
      try {
        const utter = new SpeechSynthesisUtterance(chunks[index]);
        // An unset session voice (still resolving, or none available)
        // leaves the utterance unset: the engine default speaks, exactly
        // today's behavior when no voices are available.
        const voice = sessionVoice ?? null;
        if (voice) utter.voice = voice;
        utter.rate = NARRATION_RATE;
        utter.pitch = NARRATION_PITCH;
        // Start watchdog: an eventless chunk (Android swallowed it, the
        // engine never unlocked) is spoken once more, then skipped — the
        // queue always moves, never hangs in silence. A late event from a
        // dead attempt finds chunkDone set and changes nothing.
        let chunkDone = false;
        const watchdog = setTimeout(() => {
          if (chunkDone) return;
          chunkDone = true;
          if (attempt < 1 && !done && gen === narrationGen) {
            speakChunk(attempt + 1);
          } else {
            advance();
          }
        }, SPEECH_START_WATCHDOG_MS);
        utter.onstart = () => {
          // Audibly started: the watchdog's job is over (onend/onerror
          // still advance the queue below).
          clearTimeout(watchdog);
        };
        utter.onend = () => {
          if (chunkDone) return;
          chunkDone = true;
          clearTimeout(watchdog);
          advance();
        };
        utter.onerror = () => {
          if (chunkDone) return;
          chunkDone = true;
          clearTimeout(watchdog);
          advance();
        };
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
  if (kind === "narration-file" && markerId !== undefined) {
    const url = narrationFileUrl(markerId);
    // The manifest entry existed at selection time, so a null URL here
    // is unreachable — but a narration never hangs on an unreachable.
    const played = url ? await playFile(url, markerId, gen) : false;
    // Stale file run (a stop landed mid-play): stay silent — a fallback
    // here would speak the dead run's script over the new run's voice.
    if (gen !== narrationGen) return kind;
    if (played) return kind;
    // Missing, unloadable, errored, or never-starting file: Web Speech
    // covers the run — a stalled element must never hold it silent.
    await speakWebTracked(text);
    return "web-speech";
  }
  if (kind === "web-speech") {
    await speakWebTracked(text);
    return kind;
  }
  return kind;
}

interface ActiveFile {
  audio: HTMLAudioElement;
  capId: ReturnType<typeof setTimeout>;
  finish: (played: boolean) => void;
}

let activeFile: ActiveFile | null = null;

/**
 * The run's one narration element, owned here. Created on the player's
 * tap (`primeNarration`) — or lazily by `playFile` when no tap primed
 * it — and reused across runs, so the tap-blessed element is the one
 * that sounds. Never more than one file voice at a time.
 */
let sharedAudio: HTMLAudioElement | null = null;

/**
 * Playback URL currently loaded in the shared element, as last assigned
 * below. Re-setting `src` to the URL it already holds drops the tap's
 * primed state on strict Android Chrome — so both `primeNarration` and
 * `playFile` point the element through `pointSharedAudio`, which skips a
 * redundant assignment and keeps the blessed element untouched.
 */
let sharedAudioUrl: string | null = null;

function ensureSharedAudio(): HTMLAudioElement | null {
  if (sharedAudio) return sharedAudio;
  try {
    sharedAudio = new Audio();
    return sharedAudio;
  } catch {
    return null;
  }
}

/**
 * Point the shared element at `url`, unless it already plays that URL —
 * in which case the element (and its tap blessing) is left alone. The
 * content-attribute check covers an element that arrived pre-pointed;
 * the tracked-URL check covers the usual prime-then-play sequence.
 */
function pointSharedAudio(audio: HTMLAudioElement, url: string): void {
  if (sharedAudioUrl === url) return;
  try {
    if (
      typeof audio.getAttribute === "function" &&
      audio.getAttribute("src") === url
    ) {
      sharedAudioUrl = url;
      return;
    }
  } catch {
    // Unreadable state — fall through to the assignment.
  }
  audio.src = url;
  sharedAudioUrl = url;
}

/**
 * Gesture priming: call synchronously inside the player's tap on "Carry
 * the torch — play the run" (and the retry tap). Unlocks BOTH narration
 * engines while the tap's user activation is fresh:
 *
 * - Speech: speaks one short empty utterance in-gesture, so the Web
 *   Speech fallback is unlocked on Samsung builds that otherwise never
 *   start it. Runs for every marker, file or not — the fallback is what
 *   needs the unlock.
 * - File: points the shared narration element at the marker's file and
 *   `play()`s it while activation is fresh, then pauses it back at 0 —
 *   the in-gesture `play()` call is what blesses the element on strict
 *   autoplay policies, and the run's `playFile` starts it audibly right
 *   after, without re-setting `src`. A no-op when the marker has no
 *   file (the Web Speech path is used as today) or a file is sounding.
 */
export function primeNarration(markerId: string | undefined): void {
  // Speech unlock first: unconditional, so file-less markers (whose whole
  // narration IS the fallback) get it too. The utterance is empty and
  // silent — engine activity for the unlock, nothing audible.
  try {
    if (
      typeof speechSynthesis !== "undefined" &&
      typeof SpeechSynthesisUtterance !== "undefined"
    ) {
      const unlock = new SpeechSynthesisUtterance("");
      unlock.volume = 0;
      speechSynthesis.speak(unlock);
    }
  } catch {
    // No speech engine — the file path below is unaffected.
  }
  if (activeFile) return;
  const url = narrationFileUrl(markerId);
  if (!url || !canPlayAudio()) return;
  const audio = ensureSharedAudio();
  if (!audio) return;
  try {
    pointSharedAudio(audio, url);
  } catch {
    return;
  }
  try {
    audio.currentTime = 0;
  } catch {
    // Not seekable yet — playFile re-seeks before sounding.
  }
  try {
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.catch === "function") {
      // The immediate pause below can reject the prime's play; a
      // policy-blocked prime just means the fallback covers the run.
      playPromise.catch(() => {});
    }
  } catch {
    // Policy-blocked: the Web Speech fallback covers the run as today.
  }
  // Pause at once, back at 0: pausing synchronously (rather than on
  // settle) also keeps a late prime-settle from pausing real playback.
  try {
    audio.pause();
  } catch {
    // Never sounded — nothing to quiet.
  }
  try {
    audio.currentTime = 0;
  } catch {
    // playFile re-seeks before sounding.
  }
}

/**
 * Play a pre-generated narration file through the shared narration
 * element. Resolves true when the clip played to its `ended` event (or
 * hit the duration cap, or froze mid-play after starting); false when
 * the file failed — missing, unloadable, mid-play error, rejected
 * play, or never actually starting — so the caller falls back to Web
 * Speech. A stale wait (a stop landed mid-play) also resolves false,
 * but the caller checks the generation first and stays silent instead
 * of falling back.
 */
function playFile(
  url: string,
  markerId: string,
  gen: number,
): Promise<boolean> {
  // A stop that landed before this run's audio exists: never create it.
  if (gen !== narrationGen) return Promise.resolve(false);
  // Contract-violating overlap (a previous file run never stopped):
  // silence it so two files never play at once. Settled as played so
  // the orphaned wait ends quietly instead of falling back to speech.
  if (activeFile) {
    const orphan = activeFile;
    try {
      orphan.audio.pause();
    } catch {
      // Already quiet — finishing below still ends its wait.
    }
    orphan.finish(true);
  }
  // The run sounds through the shared narration element — the same one
  // the player's tap primed — restarted at the clip's head. When the tap
  // already pointed it at this clip, `src` is left untouched: re-setting
  // the same URL drops the primed state on strict Android Chrome.
  const audio = ensureSharedAudio();
  if (!audio) return Promise.resolve(false);
  try {
    pointSharedAudio(audio, url);
  } catch {
    return Promise.resolve(false);
  }
  try {
    audio.currentTime = 0;
  } catch {
    // Not seekable before load — the clip still starts at its head.
  }
  return new Promise<boolean>((resolve) => {
    let settled = false;
    // Real-playback evidence: the `playing` event plus observed clock
    // progress. Either proves the file actually sounds.
    let playingFired = false;
    let lastTime = 0;
    let lastAdvanceAt = Date.now();
    const readTime = (): number => {
      try {
        const t = audio.currentTime;
        return typeof t === "number" ? t : 0;
      } catch {
        return 0;
      }
    };
    const isPaused = (): boolean => {
      try {
        return audio.paused !== false;
      } catch {
        return true;
      }
    };
    const noteProgress = (): void => {
      lastTime = readTime();
      lastAdvanceAt = Date.now();
    };
    const onPlaying = (): void => {
      playingFired = true;
      noteProgress();
    };
    const onTimeUpdate = (): void => {
      if (readTime() > lastTime) noteProgress();
    };
    const unlisten = (): void => {
      try {
        if (typeof audio.removeEventListener === "function") {
          audio.removeEventListener("playing", onPlaying);
          audio.removeEventListener("timeupdate", onTimeUpdate);
        }
      } catch {
        // Listeners never attached — nothing to drop.
      }
    };
    const finish = (played: boolean): void => {
      if (settled) return;
      settled = true;
      clearTimeout(capId);
      clearTimeout(watchdogId);
      clearInterval(stallId);
      unlisten();
      audio.onended = null;
      audio.onerror = null;
      if (activeFile?.finish === finish) activeFile = null;
      resolve(played);
    };
    // A stalled element (network hang, suspended output) never fires
    // `ended`: cap the wait at the clip length plus a tail and end the
    // run without a fallback voice doubling the file.
    const capId = setTimeout(() => finish(true), narrationCapMs(markerId));
    // Stall watchdog: a policy-blocked or suspended element loads but
    // never starts — no `playing`, no clock, still paused. Riding the
    // duration cap in that state is a silent run, so fail fast into the
    // Web Speech fallback instead. A genuinely playing file — the event
    // fired, or real clock progress with the element unpaused — never
    // trips it.
    const watchdogId = setTimeout(() => {
      if (settled) return;
      if (playingFired || (readTime() > 0 && !isPaused())) return;
      try {
        audio.pause();
      } catch {
        // Never sounded — finishing below still ends the wait.
      }
      finish(false);
    }, 2000);
    // Mid-play stall monitor: a file that started and then froze (no
    // clock progress for ~4 s while not ended) ends the run instead of
    // holding it silent to the cap. Settled as ended — the file already
    // sounded, so no fallback voice doubles it.
    const stallId = setInterval(() => {
      if (settled) return;
      if (!playingFired && lastTime <= 0) return;
      let ended = false;
      try {
        ended = audio.ended === true;
      } catch {
        // Unreadable state — leave the cap as the backstop.
      }
      if (ended) return;
      if (readTime() > lastTime) {
        noteProgress();
        return;
      }
      if (Date.now() - lastAdvanceAt >= 4000) {
        try {
          audio.pause();
        } catch {
          // Frozen already — finishing below still ends the wait.
        }
        finish(true);
      }
    }, 1000);
    activeFile = { audio, capId, finish };
    audio.onended = () => finish(true);
    audio.onerror = () => finish(false);
    try {
      if (typeof audio.addEventListener === "function") {
        audio.addEventListener("playing", onPlaying);
        audio.addEventListener("timeupdate", onTimeUpdate);
      }
    } catch {
      // Event-less element: the clock reads still guard the wait.
    }
    try {
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === "function") {
        void playPromise.then(
          () => {
            // A stop that landed between `play()` and its grant still
            // wins: re-pause the stale starter so it never sounds.
            if (gen !== narrationGen) {
              try {
                audio.pause();
              } catch {
                // Already quiet — the wait resolved at stop time.
              }
            }
          },
          () => finish(false),
        );
      }
    } catch {
      finish(false);
    }
  });
}

export function stopNarration(): void {
  // Bump first: any in-flight file wait whose generation no longer
  // matches is stale and will never fall back to speech (see `narrate`).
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
  // Stop the file voice, if any, and drop its pending wait so the
  // stopped `narrate` promise resolves now instead of hanging to its
  // duration cap — without playing and without falling back to speech.
  if (activeFile) {
    const file = activeFile;
    activeFile = null;
    file.finish(false);
  }
  // Pause and reset the shared element itself — the file voice above
  // sounds through it — so a primed-but-unplayed run and a stopped run
  // alike never leak audio into the next run.
  if (sharedAudio) {
    try {
      sharedAudio.pause();
    } catch {
      // Already stopped.
    }
    try {
      sharedAudio.currentTime = 0;
    } catch {
      // Unseekable — playFile re-seeks before sounding.
    }
  }
}

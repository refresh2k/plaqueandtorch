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
import { NARRATION_WPS, RUN_DURATION_S, RUN_MIN_S } from "./game-config.js";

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
 * Estimated narration length in seconds, for sizing the run's track and
 * star layout to the story up front: word count at the narrator's pace,
 * clamped to the playable span. The run still ends on the live narration
 * promise resolving — this only lays out a track the story can fill.
 * (The file's exact clip length is known from the manifest, but runs
 * are capped at RUN_DURATION_S by the engine cap backstop either way,
 * so the shared word-based estimate still sizes every layout.)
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
  if (kind === "narration-file" && markerId !== undefined) {
    const url = narrationFileUrl(markerId);
    // The manifest entry existed at selection time, so a null URL here
    // is unreachable — but a narration never hangs on an unreachable.
    const played = url ? await playFile(url, markerId, gen) : false;
    // Stale file run (a stop landed mid-play): stay silent — a fallback
    // here would speak the dead run's script over the new run's voice.
    if (gen !== narrationGen) return kind;
    if (played) return kind;
    // Missing, unloadable, or errored file: Web Speech covers the run.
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
 * Play a pre-generated narration file. Resolves true when the clip
 * played to its `ended` event (or hit the duration cap); false when the
 * file failed — missing, unloadable, mid-play error, rejected play —
 * so the caller falls back to Web Speech. A stale wait (a stop landed
 * mid-play) also resolves false, but the caller checks the generation
 * first and stays silent instead of falling back.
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
  return new Promise<boolean>((resolve) => {
    let audio: HTMLAudioElement;
    try {
      audio = new Audio(url);
    } catch {
      resolve(false);
      return;
    }
    let settled = false;
    const finish = (played: boolean): void => {
      if (settled) return;
      settled = true;
      clearTimeout(capId);
      audio.onended = null;
      audio.onerror = null;
      if (activeFile?.finish === finish) activeFile = null;
      resolve(played);
    };
    // A stalled element (network hang, suspended output) never fires
    // `ended`: cap the wait at the clip length plus a tail and end the
    // run without a fallback voice doubling the file.
    const capId = setTimeout(() => finish(true), narrationCapMs(markerId));
    activeFile = { audio, capId, finish };
    audio.onended = () => finish(true);
    audio.onerror = () => finish(false);
    try {
      const started = audio.play();
      if (started && typeof started.catch === "function") {
        void started.then(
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
    try {
      file.audio.pause();
    } catch {
      // Already stopped — finishing below still ends the wait.
    }
    file.finish(false);
  }
}
